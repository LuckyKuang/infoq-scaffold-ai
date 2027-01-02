import OssUpload, { type OssUploadProps } from './OssUpload';

/** 上传图片，可以放大预览。 */
export default function ImageUpload(props: OssUploadProps) {
  return <OssUpload kind="image" {...props} />;
}
