# syntax=docker/dockerfile:1.7
# Build from the repository root. Configuration is mounted at runtime.
FROM node:26.15.1 AS builder

LABEL maintainer="Pontus"

WORKDIR /infoq/react

RUN npm install --global --allow-scripts=pnpm pnpm@12.30.1

COPY frontend-react/package.json frontend-react/pnpm-lock.yaml frontend-react/pnpm-workspace.yaml ./

RUN pnpm install --frozen-lockfile --network-concurrency=2

ARG VITE_APP_CONTEXT_PATH=/react/

ENV VITE_APP_CONTEXT_PATH=${VITE_APP_CONTEXT_PATH} \
    VITE_APP_PORT=80 \
    CI=true \
    NODE_OPTIONS=--max-old-space-size=1280 \
    VITE_BUILD_COMPRESS=none

COPY tools/production_config.mjs /infoq/tools/production_config.mjs
COPY deploy/bin/render-gateway.mjs /infoq/deploy/bin/render-gateway.mjs
COPY frontend-react/ ./

RUN pnpm run build:prod

FROM nginx:1.31.11

ENV TZ=Asia/Shanghai \
    NGINX_PORT=80

RUN ln -snf /usr/share/zoneinfo/${TZ} /etc/localtime \
    && echo ${TZ} > /etc/timezone

COPY --from=builder /infoq/react/dist/ /usr/share/nginx/html/react/

EXPOSE 80

CMD ["sh", "-c", "printf '%s\n' 'server {' \"    listen ${NGINX_PORT};\" '    server_name _;' '    root /usr/share/nginx/html;' '    index index.html;' '    location = / { return 302 /react/; }' '    location = /react { return 302 /react/; }' '    location = /react/index.html { add_header Cache-Control \"no-cache, no-store, must-revalidate\"; try_files /react/index.html =404; }' '    location = /react/config.js { add_header Cache-Control \"no-store\"; try_files /react/config.js =404; }' '    location ^~ /react/assets/ { try_files $uri =404; }' '    location ^~ /react/ { try_files $uri $uri/ /react/index.html; }' '}' > /etc/nginx/conf.d/default.conf && exec nginx -g 'daemon off;'"]
