#!/usr/bin/env bash
set -euo pipefail
umask 077

command="${1:-}"
run_id="${2:-}"
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repository_root="$(cd "${script_dir}/../../.." && pwd)"
. "${repository_root}/deploy/bin/deploy-paths.sh"
state_root="${INFOQ_DEPLOY_ROOT:-/infoq}"
state_root="${state_root%/}"
maven_repo="${MIDDLEWARE_MAVEN_REPO:-/mnt/c/DevTools/repo}"

usage() {
  echo "Usage: run-elasticsearch-it.sh prepare [run-id] | config <run-id> | verify <run-id> | stop <run-id> | status <run-id>" >&2
  exit 64
}

require_wsl_docker() {
  grep -qi microsoft /proc/version || { echo "This verifier must run inside WSL2" >&2; exit 78; }
  docker info --format '{{.OperatingSystem}}|{{.ServerVersion}}' | grep -Eqi '(Debian|Ubuntu).*\|' || { echo "Docker CE/Moby Debian or Ubuntu daemon is required" >&2; exit 78; }
  docker compose version >/dev/null
}

validate_run_paths() {
  [[ "${run_id}" =~ ^[a-z0-9][a-z0-9-]{0,47}$ ]] || { echo "Invalid run-id: use 1-48 lowercase letters, digits or hyphens, beginning with a letter/digit" >&2; exit 64; }
  deploy_assert_safe_path "${state_root}" || exit 64
  case "${state_root}${maven_repo}" in
    *'$'*|*'#'*|*$'\n'*|*$'\r'*) echo "IT paths must not contain dotenv expressions, comments or line breaks" >&2; exit 64 ;;
  esac
  data_dir="${state_root}/elasticsearch-it/${run_id}/data"
  deploy_assert_safe_path "${data_dir}" || exit 64
}

resolve_paths() {
  [ -n "${run_id}" ] || usage
  validate_run_paths
  secret_dir="${state_root}/elasticsearch-it/secrets/${run_id}"
  env_file="${secret_dir}/compose.env"
  evidence_dir="${repository_root}/tmp/elasticsearch-wsl2/${run_id}"
  [ -f "${env_file}" ] || { echo "Unknown Elasticsearch run: ${run_id}" >&2; exit 66; }
  deploy_assert_safe_path "${secret_dir}" || exit 64
  deploy_assert_file_target "${env_file}" || exit 64
  grep -Fxq "MIDDLEWARE_RUN_ID=${run_id}" "${env_file}" &&
    grep -Fxq "MIDDLEWARE_SECRET_DIR=${secret_dir}" "${env_file}" &&
    grep -Fxq "MIDDLEWARE_ES_DATA_DIR=${data_dir}" "${env_file}" || {
      echo "Elasticsearch run env does not match its isolated paths; prepare a new run (legacy shared data must be preserved)" >&2; exit 78;
    }
}

compose() (
  local key value
  while IFS='=' read -r key value; do
    [[ "${key}" =~ ^(MIDDLEWARE_|ES_|MYSQL_|REDIS_|MINIO_|INFOQ_|SECURITY_)[A-Z0-9_]+$ ]] || { echo "Invalid run env key" >&2; exit 64; }
    unset "${key}"
  done < "${env_file}"
  docker compose --env-file "${env_file}" -p "infoq-elasticsearch-it-${run_id}" \
    -f "${repository_root}/deploy/docker/docker-compose.elasticsearch-it.yml" "$@"
)

redact() {
  local file="$1"
  awk -v env_file="${env_file}" '
    BEGIN {
      while ((getline line < env_file) > 0) {
        separator = index(line, "=")
        key = substr(line, 1, separator - 1)
        value = substr(line, separator + 1)
        if (key ~ /PASSWORD|COOKIE/ || key == "SECURITY_TOKEN_SECRET") {
          if (length(value)) secrets[++count] = value
        }
      }
      close(env_file)
    }
    {
      line = $0
      for (i = 1; i <= count; i++) {
        remaining = line
        line = ""
        while ((position = index(remaining, secrets[i])) > 0) {
          line = line substr(remaining, 1, position - 1) "<redacted>"
          remaining = substr(remaining, position + length(secrets[i]))
        }
        line = line remaining
      }
      print line
    }
  ' "${file}" > "${file}.redacted"
  mv "${file}.redacted" "${file}"
}

record_image() {
  local image="$1"
  docker image inspect "${image}" --format "{{.Id}} {{index .RepoDigests 0}}" >> "${evidence_dir}/images.txt"
}

run_verifier() {
  local log_file="$1"
  shift
  set +e
  compose "$@" > "${log_file}" 2>&1
  local status=$?
  set -e
  redact "${log_file}"
  return "${status}"
}

wait_for_one_shot() {
  local service="$1"
  local deadline=$((SECONDS + 240))
  while [ "${SECONDS}" -lt "${deadline}" ]; do
    local container_id
    container_id="$(compose ps --all -q "${service}")"
    if [ -n "${container_id}" ]; then
      local state
      state="$(docker inspect --format "{{.State.Status}}:{{.State.ExitCode}}" "${container_id}")"
      case "${state}" in
        exited:0) return 0 ;;
        exited:*|dead:*) echo "${service} failed with ${state}" >&2; return 1 ;;
      esac
    fi
    sleep 1
  done
  echo "Timed out waiting for ${service} to complete" >&2
  return 75
}

capture_service_logs() {
  local service="$1"
  local log_file="${evidence_dir}/elasticsearch-${service}.log"
  local container_id
  container_id="$(compose ps --all -q "${service}")"
  if [ -n "${container_id}" ]; then
    docker logs "${container_id}" > "${log_file}" 2>&1 || true
  else
    : > "${log_file}"
  fi
  redact "${log_file}"
}

render_config() {
  local output="${evidence_dir}/compose-elasticsearch.yaml"
  local status=0
  compose config > "${output}" || status=$?
  redact "${output}"
  return "${status}"
}

copy_surefire_reports() {
  local phase="$1"
  local report_dir="${repository_root}/backend/infoq-plugin/infoq-plugin-elasticsearch/target/surefire-reports"
  [ -d "${report_dir}" ] || return 0
  local destination="${evidence_dir}/elasticsearch-surefire-reports/${phase}"
  mkdir -p "${destination}"
  while IFS= read -r report; do
    redact "${report}"
    cp "${report}" "${destination}/"
  done < <(find "${report_dir}" -maxdepth 1 -type f \( -name 'TEST-*.xml' -o -name '*.txt' \) -print)
}

prepare() {
  local created_run_id="${run_id:-$(date -u +%Y%m%d%H%M%S)-$(od -An -N4 -tx1 /dev/urandom | tr -d ' \n')}"
  run_id="${created_run_id}"
  validate_run_paths
  require_wsl_docker
  secret_dir="${state_root}/elasticsearch-it/secrets/${run_id}"
  evidence_dir="${repository_root}/tmp/elasticsearch-wsl2/${run_id}"
  [ ! -e "${secret_dir}" ] || { echo "Run already exists: ${run_id}" >&2; exit 73; }
  [ ! -e "${state_root}/elasticsearch-it/${run_id}" ] || { echo "Run data already exists: ${run_id}; use a new run-id" >&2; exit 73; }
  [ -d "${maven_repo}" ] || { echo "Maven repository is unavailable: ${maven_repo}" >&2; exit 78; }
  deploy_assert_safe_path "${secret_dir}"
  mkdir -p "${secret_dir}" "${evidence_dir}" "${data_dir}" \
    "${state_root}/server/temp" /tmp/infoq-deploy
  chmod 0700 "${secret_dir}" "${evidence_dir}"
  docker build -f "${repository_root}/deploy/docker/elasticsearch/Dockerfile" \
    -t infoq/elasticsearch-tools:2.1.8 "${repository_root}/deploy/docker/elasticsearch" \
    > "${evidence_dir}/elasticsearch-tools-build.log" 2>&1
  docker run --rm --user 0:0 \
    -e "MIDDLEWARE_RUN_ID=${run_id}" \
    -e "MIDDLEWARE_SECRET_DIR=${secret_dir}" \
    -e "MIDDLEWARE_MAVEN_REPO=${maven_repo}" \
    -e "MIDDLEWARE_ES_DATA_DIR=${data_dir}" \
    -e "INFOQ_DEPLOY_ROOT=${state_root}" \
    -v "${secret_dir}:/run/secrets:rw" \
    infoq/elasticsearch-tools:2.1.8 /opt/infoq-elasticsearch/prepare-run.sh \
    > "${evidence_dir}/prepare.log" 2>&1
  printf 'run_id=%s\nproject=%s\nsecret_directory=%s\nevidence_directory=%s\n' \
    "${run_id}" "infoq-elasticsearch-it-${run_id}" "${secret_dir}" "${evidence_dir}" > "${evidence_dir}/state.txt"
  echo "${run_id}"
}

(( $# <= 2 )) || usage
case "${command}" in
  prepare)
    prepare
    ;;
  config)
    resolve_paths
    mkdir -p "${evidence_dir}"
    chmod 0700 "${evidence_dir}"
    render_config
    echo "Elasticsearch compose config passed"
    ;;
  verify)
    resolve_paths
    mkdir -p "${evidence_dir}"
    chmod 0700 "${evidence_dir}"
    render_config
    compose up -d es-security-init > "${evidence_dir}/elasticsearch-up.log" 2>&1
    if ! wait_for_one_shot es-security-init; then
      capture_service_logs elasticsearch
      capture_service_logs es-security-init
      compose ps --all > "${evidence_dir}/elasticsearch-ps.txt" 2>&1
      exit 1
    fi
    record_image "docker.elastic.co/elasticsearch/elasticsearch:9.5.8"
    if ! run_verifier "${evidence_dir}/elasticsearch-verifier.log" run --rm --no-deps es-verifier; then
      copy_surefire_reports positive
      capture_service_logs elasticsearch
      capture_service_logs es-security-init
      compose ps --all > "${evidence_dir}/elasticsearch-ps.txt" 2>&1
      exit 1
    fi
    copy_surefire_reports positive
    compose stop elasticsearch > "${evidence_dir}/elasticsearch-stop.log" 2>&1
    if ! run_verifier "${evidence_dir}/elasticsearch-unavailable-verifier.log" run --rm --no-deps -e INFOQ_IT_ES_EXPECT_UNAVAILABLE=true es-verifier; then
      copy_surefire_reports unavailable
      compose ps --all > "${evidence_dir}/elasticsearch-ps.txt" 2>&1
      exit 1
    fi
    compose ps --all > "${evidence_dir}/elasticsearch-ps.txt" 2>&1
    capture_service_logs elasticsearch
    capture_service_logs es-security-init
    copy_surefire_reports unavailable
    ;;
  stop)
    resolve_paths
    compose down --remove-orphans > "${evidence_dir}/elasticsearch-down.log" 2>&1
    printf 'stopped_at=%s\n' "$(date -u -Is)" >> "${evidence_dir}/state.txt"
    ;;
  status)
    resolve_paths
    compose ps --all
    ;;
  *)
    usage
    ;;
esac
