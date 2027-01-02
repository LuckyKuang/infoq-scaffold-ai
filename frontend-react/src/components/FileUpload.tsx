import OssUpload, { type OssUploadProps } from './OssUpload';

/** 上传文档，默认支持常用的办公文件。 */
export default function FileUpload(props: OssUploadProps) {
  return <OssUpload kind="file" {...props} />;
}
