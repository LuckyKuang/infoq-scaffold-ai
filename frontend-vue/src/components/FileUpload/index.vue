<template>
  <div class="file-upload">
    <el-upload
      v-model:file-list="fileList"
      name="file"
      multiple
      :action="uploadAction"
      :headers="uploadHeaders"
      :accept="accept"
      :limit="limit"
      :disabled="disabled || hydrating"
      :before-upload="handleBeforeUpload"
      :before-remove="handleBeforeRemove"
      :on-success="handleUploadSuccess"
      :on-error="handleUploadError"
      :on-remove="handleRemove"
      :on-exceed="handleExceed"
    >
      <el-button v-if="!disabled && fileList.length < limit" type="primary">选取文件</el-button>
    </el-upload>
    <div v-if="showTip && !disabled" class="file-upload-tip">
      请上传大小不超过 <em>{{ fileSize }}MB</em>，格式为 <em>{{ normalizedFileTypes.join('/') }}</em> 的文件
    </div>
  </div>
</template>

<script setup name="FileUpload" lang="ts">
import { runtimeConfig } from '@/config/runtime';

import { delOss, listByIds } from '@/api/system/oss';
import modal from '@/plugins/modal';
import { globalHeaders } from '@/utils/request';
import type { OssVO } from '@/api/system/oss/types';
import type { UploadFile, UploadFiles, UploadProps, UploadRawFile, UploadUserFile } from 'element-plus/es/components/upload';

interface UploadResponse {
  code?: number;
  data?: Partial<Pick<OssVO, 'ossId' | 'fileName' | 'originalName' | 'url'>>;
  msg?: string;
}

type OssUploadUserFile = UploadUserFile & {
  ossId?: string | number;
};

type OssUploadFile = UploadFile & {
  ossId?: string | number;
};

const props = withDefaults(
  defineProps<{
    modelValue?: string;
    limit?: number;
    fileSize?: number;
    fileType?: string[];
    showTip?: boolean;
    disabled?: boolean;
  }>(),
  {
    modelValue: '',
    limit: 5,
    fileSize: 5,
    fileType: () => ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'pdf'],
    showTip: true,
    disabled: false
  }
);

const emit = defineEmits<{
  (event: 'update:modelValue', value: string): void;
}>();

const fileList = ref<OssUploadUserFile[]>([]);
const uploadAction = computed(() => `${runtimeConfig.apiBase}/resource/oss/upload`);
const uploadHeaders = computed(() => globalHeaders());
const normalizedFileTypes = computed(() => props.fileType.map((item) => item.replace(/^\./, '').toLowerCase()).filter(Boolean));
const accept = computed(() => normalizedFileTypes.value.map((item) => `.${item}`).join(','));

let hydrateVersion = 0;
/** 已有内容读取完成前不能上传，否则会丢失其中一部分 */
const hydrating = ref(false);

const normalizeModelValue = (value?: string) =>
  (value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .join(',');

const toValueString = (list: OssUploadUserFile[]) =>
  list
    .map((item) => item.ossId)
    .filter(Boolean)
    .join(',');

const toUploadFile = (item: OssVO, index: number): OssUploadUserFile => ({
  // 文件编号超出数字精度，不能转为数字作为标识
  uid: index,
  name: item.originalName || item.fileName || String(item.ossId),
  status: 'success',
  url: item.url,
  ossId: item.ossId
});

const syncModelValue = () => {
  emit('update:modelValue', toValueString(fileList.value));
};

/** 全部上传结束，或表单被清空后，关闭上传提示 */
watch(
  () => fileList.value.some((item) => item.status === 'ready' || item.status === 'uploading'),
  (busy) => {
    if (!busy) modal.closeLoading();
  }
);

watch(
  () => props.modelValue,
  async (value) => {
    const nextValue = normalizeModelValue(value);
    if (!nextValue) {
      hydrateVersion++;
      hydrating.value = false;
      fileList.value = [];
      return;
    }

    if (nextValue === toValueString(fileList.value)) {
      return;
    }

    const currentVersion = ++hydrateVersion;
    hydrating.value = true;
    try {
      const { data } = await listByIds(nextValue);
      if (currentVersion === hydrateVersion) {
        fileList.value = data.map(toUploadFile);
      }
    } catch {
      // 失败原因已由请求封装提示；保留编号，继续上传时不会丢失已有文件
      if (currentVersion === hydrateVersion) {
        fileList.value = nextValue.split(',').map((ossId, index) => toUploadFile({ ossId } as OssVO, index));
      }
    } finally {
      if (currentVersion === hydrateVersion) hydrating.value = false;
    }
  },
  { immediate: true }
);

const handleBeforeUpload: UploadProps['beforeUpload'] = (file: UploadRawFile) => {
  const fileName = file.name;
  const fileExt = fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase() : '';
  if (!normalizedFileTypes.value.includes(fileExt)) {
    modal.msgError(`文件格式不正确，请上传 ${normalizedFileTypes.value.join('/')} 格式文件`);
    return false;
  }
  if (fileName.includes(',')) {
    modal.msgError('文件名不能包含英文逗号');
    return false;
  }
  if (props.fileSize > 0 && file.size / 1024 / 1024 > props.fileSize) {
    modal.msgError(`上传文件大小不能超过 ${props.fileSize}MB`);
    return false;
  }
  modal.loading('正在上传文件，请稍候...');
  return true;
};

const handleUploadSuccess: UploadProps['onSuccess'] = ({ code, msg, data }: UploadResponse, uploadFile: UploadFile) => {
  if (code !== 200 || !data?.ossId) {
    modal.msgError((code !== 200 && msg) || '上传文件响应格式错误');
    fileList.value = fileList.value.filter((item) => item.uid !== uploadFile.uid);
    return;
  }
  Object.assign(uploadFile, { name: data.originalName || data.fileName, url: data.url, ossId: data.ossId });
  syncModelValue();
};

const handleUploadError: UploadProps['onError'] = () => modal.msgError('上传文件失败');

const handleBeforeRemove: UploadProps['beforeRemove'] = async ({ ossId }: OssUploadFile) => {
  // 没有上传成功的文件不需要删除
  if (!ossId) return true;
  try {
    await delOss(ossId);
    return true;
  } catch {
    // 失败原因已由请求封装提示
    return false;
  }
};

const handleRemove: UploadProps['onRemove'] = (_uploadFile: UploadFile, uploadFiles: UploadFiles) => {
  fileList.value = uploadFiles as OssUploadUserFile[];
  syncModelValue();
};

const handleExceed: UploadProps['onExceed'] = () => {
  modal.msgError(`最多上传 ${props.limit} 个文件`);
};
</script>

<style scoped lang="scss">
.file-upload-tip {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.5;
  margin-top: 6px;

  em {
    color: var(--el-color-danger);
    font-style: normal;
    font-weight: 600;
  }
}
</style>
