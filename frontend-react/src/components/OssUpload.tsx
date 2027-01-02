import { useEffect, useRef, useState } from 'react';
import { PlusOutlined, UploadOutlined } from '@ant-design/icons';
import { Button, Image, Upload } from 'antd';
import { delOss, listByIds, uploadOss } from '@/api/system/oss';
import modal from '@/utils/modal';
import { type UploadKind, uploadKinds, uploadRefusal } from '@/utils/upload-rules';

export type OssUploadProps = {
  /** 已上传文件的编号，多个用逗号分隔。 */
  value?: string | null;
  limit?: number;
  /** 单个文件的大小上限（MB），0 表示不限制。 */
  fileSize?: number;
  fileType?: string[];
  showTip?: boolean;
  disabled?: boolean;
  onChange?: (value: string) => void;
};

type Stored = { name: string; url?: string };

const parseIds = (value?: string | null) =>
  (value || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

/** 上传到对象存储，表单中只保存文件编号。 */
export default function OssUpload({
  kind,
  value,
  limit = 5,
  fileSize = 5,
  fileType = uploadKinds[kind].types,
  showTip = true,
  disabled = false,
  onChange
}: OssUploadProps & { kind: UploadKind }) {
  const { name, unit } = uploadKinds[kind];
  const types = fileType.map((type) => type.replace(/^\./, '').toLowerCase()).filter(Boolean);
  const ids = parseIds(value);
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  });

  // 已经知道名称和地址的文件；不在其中的编号需要先读取
  const [files, setFiles] = useState<Record<string, Stored>>({});
  const unread = ids.filter((id) => !files[id]).join(',');
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string>();

  useEffect(() => {
    if (!unread) return;
    const read = async () => {
      // 读取失败时请求层已提示；仍以编号显示，继续上传不会丢失原有的文件
      const found: Record<string, Stored> = Object.fromEntries(unread.split(',').map((id) => [id, { name: id }]));
      try {
        const { data } = await listByIds(unread);
        for (const item of data) found[String(item.ossId)] = { name: item.originalName || item.fileName, url: item.url };
      } finally {
        setFiles((previous) => ({ ...previous, ...found }));
      }
    };
    void read();
  }, [unread]);

  const uploadOne = async (file: File) => {
    const { data } = await uploadOss(file);
    if (!data?.ossId) {
      modal.msgError(`上传${name}响应格式错误`);
      return [];
    }
    return [{ id: String(data.ossId), name: file.name, url: data.url }];
  };

  const uploadAll = async (selected: File[]) => {
    if (ids.length + selected.length > limit) {
      modal.msgError(`最多上传 ${limit} ${unit}`);
      return;
    }
    const accepted = selected.filter((file) => {
      const reason = uploadRefusal(file, kind, types, fileSize);
      if (reason) modal.msgError(reason);
      return !reason;
    });
    if (!accepted.length) return;

    setUploading(true);
    modal.loading(`正在上传${name}，请稍候...`);
    const results = await Promise.allSettled(accepted.map(uploadOne));
    modal.closeLoading();
    setUploading(false);
    const stored = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    // 上传期间表单已清空或换成其他内容时不再写入
    if (!stored.length || valueRef.current !== value) return;
    setFiles((previous) => ({ ...previous, ...Object.fromEntries(stored.map(({ id, ...file }) => [id, file])) }));
    onChange?.([...ids, ...stored.map((file) => file.id)].join(','));
  };

  const remove = async (removed: string) => {
    await delOss(removed);
    // 等待期间可能又删除了其他文件
    onChange?.(
      parseIds(valueRef.current)
        .filter((id) => id !== removed)
        .join(',')
    );
    return false;
  };

  const locked = disabled || uploading || Boolean(unread);
  const picker = kind === 'image' ? <PlusOutlined aria-label="选择图片" /> : <Button icon={<UploadOutlined />}>选取文件</Button>;

  return (
    <div>
      <Upload
        multiple
        accept={types.map((type) => `.${type}`).join(',')}
        listType={kind === 'image' ? 'picture-card' : 'text'}
        disabled={locked}
        showUploadList={{ showRemoveIcon: !disabled }}
        fileList={ids.filter((id) => files[id]).map((id) => ({ uid: id, status: 'done' as const, ...files[id] }))}
        beforeUpload={(file, selected) => {
          // 一次选择的文件一起上传，全部结束后才写入表单
          if (file === selected.at(-1)) void uploadAll(selected);
          return Upload.LIST_IGNORE;
        }}
        onRemove={(file) => remove(file.uid)}
        onPreview={kind === 'image' ? (file) => setPreview(file.url) : undefined}
      >
        {disabled || ids.length >= limit ? null : picker}
      </Upload>
      {preview && <Image src={preview} style={{ display: 'none' }} preview={{ open: true, onOpenChange: () => setPreview(undefined) }} />}
      {showTip && !disabled && (
        <div style={{ color: 'var(--iq-content-muted)', marginTop: 6 }}>
          请上传
          {fileSize > 0 && (
            <>
              大小不超过 <b style={{ color: '#ff4d4f' }}>{fileSize}MB</b>，
            </>
          )}
          格式为 <b style={{ color: '#ff4d4f' }}>{types.join('/')}</b> 的{name}
        </div>
      )}
    </div>
  );
}
