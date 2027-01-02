export type UploadKind = 'file' | 'image';

export const uploadKinds: Record<UploadKind, { name: string; unit: string; types: string[] }> = {
  file: { name: '文件', unit: '个文件', types: ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'pdf'] },
  image: { name: '图片', unit: '张图片', types: ['png', 'jpg', 'jpeg'] }
};

/** 图片类型与扩展名不同的写法，例如 jpg 的类型是 image/jpeg。 */
const imageSubtypes: Record<string, string> = { jpg: 'jpeg', svg: 'svg+xml' };

/** 不能上传的原因；可以上传时为空。maxSize 以 MB 为单位，0 表示不限制。 */
export const uploadRefusal = (file: File, kind: UploadKind, types = uploadKinds[kind].types, maxSize = 5) => {
  const extension = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase();
  const isImage = kind === 'image' && types.some((type) => file.type === `image/${imageSubtypes[type] ?? type}`);
  if (!(file.name.includes('.') && types.includes(extension)) && !isImage) {
    return `文件格式不正确，请上传 ${types.join('/')} ${kind === 'image' ? '图片' : ''}格式文件`;
  }
  // 多个文件的编号以英文逗号分隔保存
  if (file.name.includes(',')) return '文件名不能包含英文逗号';
  if (maxSize && file.size / 1024 / 1024 > maxSize) return `上传${uploadKinds[kind].name}大小不能超过 ${maxSize}MB`;
  return undefined;
};
