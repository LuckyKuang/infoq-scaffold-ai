import { Descriptions, Tag } from 'antd';
import useDictOptions from '@/hooks/useDictOptions';
import type { OperLogVO } from '@/api/monitor/operLog/types';
import CrudModal from '@/components/CrudModal';

type OperInfoDialogProps = {
  open: boolean;
  record?: OperLogVO;
  onClose: () => void;
};

const joined = (separator: string, ...parts: (string | undefined)[]) => parts.filter(Boolean).join(separator) || '-';

/** 参数通常是 JSON，格式化后显示；不是 JSON 或过长被截断时原样显示。 */
const jsonBlock = (value: string) => {
  let text = value || '-';
  try {
    text = JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    // 原样显示
  }
  return <pre style={{ maxHeight: 300, overflowY: 'auto', whiteSpace: 'pre-wrap', margin: 0 }}>{text}</pre>;
};

export default function OperInfoDialog({ open, record, onClose }: OperInfoDialogProps) {
  const dict = useDictOptions('sys_oper_type');
  const businessType = dict.sys_oper_type?.find((item) => item.value === String(record?.businessType))?.label;

  return (
    <CrudModal width={700} footer={null} open={open} title="操作日志详细" onCancel={onClose}>
      {record && (
        <Descriptions
          bordered
          column={1}
          size="small"
          styles={{
            label: { minWidth: 100 },
            content: { maxWidth: 300, whiteSpace: 'normal', wordBreak: 'break-all' }
          }}
        >
          <Descriptions.Item label="操作状态">
            {record.status === 0 ? <Tag color="success">正常</Tag> : <Tag color="error">失败</Tag>}
          </Descriptions.Item>
          <Descriptions.Item label="登录信息">
            {joined(' / ', record.operName, record.deptName, record.operIp, record.operLocation)}
          </Descriptions.Item>
          <Descriptions.Item label="请求信息">{joined(' ', record.requestMethod, record.operUrl)}</Descriptions.Item>
          <Descriptions.Item label="操作模块">{joined(' / ', record.title, businessType)}</Descriptions.Item>
          <Descriptions.Item label="操作方法">{record.method}</Descriptions.Item>
          <Descriptions.Item label="请求参数">{jsonBlock(record.operParam)}</Descriptions.Item>
          <Descriptions.Item label="返回参数">{jsonBlock(record.jsonResult)}</Descriptions.Item>
          <Descriptions.Item label="消耗时间">{record.costTime}ms</Descriptions.Item>
          <Descriptions.Item label="操作时间">{record.operTime}</Descriptions.Item>
          {record.status !== 0 && (
            <Descriptions.Item label="异常信息">
              <span style={{ color: '#ff4d4f' }}>{record.errorMsg}</span>
            </Descriptions.Item>
          )}
        </Descriptions>
      )}
    </CrudModal>
  );
}
