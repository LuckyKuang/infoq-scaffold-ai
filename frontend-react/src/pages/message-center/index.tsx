import { Button, Card, Empty, Flex, Popconfirm, Spin, Tag, Typography } from 'antd';
import { CheckOutlined, DeleteOutlined } from '@ant-design/icons';
import { useEffect } from 'react';
import { useNoticeStore } from '@/store/modules/notice';
import { messageText } from '@/utils/message';
import './index.css';

const levelColor: Record<string, string> = {
  info: 'blue',
  success: 'green',
  warning: 'orange',
  error: 'red'
};

export default function MessageCenterPage() {
  const notices = useNoticeStore((state) => state.notices);
  const loading = useNoticeStore((state) => state.loading);
  const refresh = useNoticeStore((state) => state.refresh);
  const markRead = useNoticeStore((state) => state.markRead);
  const markAllRead = useNoticeStore((state) => state.markAllRead);
  const deleteByIds = useNoticeStore((state) => state.deleteByIds);

  useEffect(() => {
    void refresh(100);
  }, [refresh]);

  return (
    <Card
      title="消息中心"
      extra={
        <Button icon={<CheckOutlined />} onClick={() => void markAllRead()}>
          全部标为已读
        </Button>
      }
    >
      <Spin spinning={loading}>
        {notices.length === 0 && <Empty description={loading ? '' : '暂无消息'} />}
        {notices.map((item) => (
          <Flex key={item.messageId} className="message-row" align="center" gap="middle">
            <div style={{ flex: 1, minWidth: 0 }}>
              <Flex align="center" gap="small">
                <Typography.Text strong={!item.readTime}>{item.title}</Typography.Text>
                <Tag color={levelColor[item.messageLevel]}>{item.messageLevel}</Tag>
              </Flex>
              <div className="message-body">{messageText(item)}</div>
              <Typography.Text type="secondary">{item.createTime}</Typography.Text>
            </div>
            {!item.readTime && (
              <Button type="link" onClick={() => void markRead(item.messageId)}>
                标为已读
              </Button>
            )}
            <Popconfirm title="确认删除这条消息？" onConfirm={() => void deleteByIds([item.messageId])}>
              <Button type="text" danger icon={<DeleteOutlined />} aria-label="删除消息" />
            </Popconfirm>
          </Flex>
        ))}
      </Spin>
    </Card>
  );
}
