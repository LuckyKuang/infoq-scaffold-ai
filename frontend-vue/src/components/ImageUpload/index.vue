<template>
  <div class="image-upload">
    <el-upload
      v-model:file-list="fileList"
      name="file"
      multiple
      list-type="picture-card"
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
      <div v-if="!disabled && fileList.length < limit" class="image-upload-trigger" aria-label="选择图片">
        <span class="image-upload-plus">+</span>
        <span>选择图片</span>
      </div>
    </el-upload>
    <div v-if="showTip && !disabled" class="image-upload-tip">
      请上传大小不超过 <em>{{ fileSize }}MB</em>，格式为 <em>{{ normalizedFileTypes.join('/') }}</em> 的图片
    </div>
  </div>
</template>

<script setup name="ImageUpload" lang="ts">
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
    fileType: () => ['png', 'jpg', 'jpeg'],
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

const toMimeTypes = (types: string[]) =>
  types.map((type) => {
    if (type === 'jpg') {
      return 'image/jpeg';
    }
    if (type === 'svg') {
      return 'image/svg+xml';
    }
    return `image/${type}`;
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
      // 失败原因已由请求封装提示；保留编号，继续上传时不会丢失已有图片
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
  const mimeTypes = toMimeTypes(normalizedFileTypes.value);
  const isAllowedImage = normalizedFileTypes.value.includes(fileExt) || mimeTypes.includes(file.type.toLowerCase());
  if (!isAllowedImage) {
    modal.msgError(`文件格式不正确，请上传 ${normalizedFileTypes.value.join('/')} 图片格式文件`);
    return false;
  }
  if (fileName.includes(',')) {
    modal.msgError('文件名不能包含英文逗号');
    return false;
  }
  if (props.fileSize > 0 && file.size / 1024 / 1024 > props.fileSize) {
    modal.msgError(`上传图片大小不能超过 ${props.fileSize}MB`);
    return false;
  }
  modal.loading('正在上传图片，请稍候...');
  return true;
};

const handleUploadSuccess: UploadProps['onSuccess'] = ({ code, msg, data }: UploadResponse, uploadFile: UploadFile) => {
  if (code !== 200 || !data?.ossId) {
    modal.msgError((code !== 200 && msg) || '上传图片响应格式错误');
    fileList.value = fileList.value.filter((item) => item.uid !== uploadFile.uid);
    return;
  }
  Object.assign(uploadFile, { url: data.url, ossId: data.ossId });
  syncModelValue();
};

const handleUploadError: UploadProps['onError'] = () => modal.msgError('上传图片失败');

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
  modal.msgError(`最多上传 ${props.limit} 张图片`);
};
</script>

<style scoped lang="scss">
.image-upload-trigger {
  align-items: center;
  color: var(--el-text-color-secondary);
  display: flex;
  flex-direction: column;
  font-size: 13px;
  gap: 6px;
  justify-content: center;
}

.image-upload-plus {
  font-size: 28px;
  line-height: 1;
}

.image-upload-tip {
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
