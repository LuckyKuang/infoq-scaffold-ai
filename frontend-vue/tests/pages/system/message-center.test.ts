import MessageCenterPage from '@/views/message-center/index.vue';
import { open } from '../../support/app';
import { backend, fail, ok, page } from '../../support/backend';
import { messages } from '../../support/screen';

const message = (messageId: number, messageLevel: string, more = {}) => ({
  messageId,
  title: `消息${messageId}`,
  content: `内容${messageId}`,
  messageLevel,
  readTime: '2027-01-02 09:00:00',
  createTime: '2027-01-01 08:30:00',
  ...more
});
const unread = message(1, 'warning', { readTime: null });

describe('消息中心', () => {
  const serve = (...rows: unknown[]) =>
    backend
      .on('GET /system/message/list', page(rows))
      .on('GET /system/message/unread-count', ok(rows.filter((row) => !(row as typeof unread).readTime).length));
  const items = () =>
    [...document.querySelectorAll('.message-row')].map((row) => ({
      text: [...row.querySelectorAll('.message-title, .message-body, .message-time')].map((part) => part.textContent),
      unread: Boolean(row.querySelector('.unread')),
      buttons: [...row.querySelectorAll('button')].map((button) => button.textContent || button.getAttribute('aria-label'))
    }));

  it('列出最近 100 条消息，突出未读消息', async () => {
    serve(unread, message(2, 'info', { content: null }));

    await open(MessageCenterPage);

    expect(backend.last('GET /system/message/list').query).toEqual({ pageNum: '1', pageSize: '100' });
    expect(items()).toEqual([
      { text: ['消息1warning', '内容1', '2027-01-01 08:30:00'], unread: true, buttons: ['标为已读', '删除消息'] },
      { text: ['消息2info', '', '2027-01-01 08:30:00'], unread: false, buttons: ['删除消息'] }
    ]);
  });

  it('不同级别使用不同颜色，未知级别按普通信息显示', async () => {
    serve(...['info', 'success', 'warning', 'error', 'other'].map((level, index) => message(index + 1, level)));

    await open(MessageCenterPage);

    expect([...document.querySelectorAll('.el-tag')].map((tag) => tag.className.match(/el-tag--(?!light|small)(\w+)/)![1])).toEqual([
      'primary',
      'success',
      'warning',
      'danger',
      'info'
    ]);
  });

  it('通知公告的富文本正文只显示文字，其他消息原样显示', async () => {
    const html = '<p>今晚<strong>停机</strong>&lt;维护&gt;</p><ul><li>提前保存</li></ul><p><img src="/a.png" onerror="alert(1)"></p>';
    serve(message(1, 'info', { content: html, source: 'system_notice' }), message(2, 'info', { content: '库存<b>10', source: 'stock' }));

    await open(MessageCenterPage);

    expect(items().map((item) => item.text[1])).toEqual(['今晚停机<维护>\n提前保存\n[图片]', '库存<b>10']);
  });

  it('没有消息时显示“暂无消息”', async () => {
    serve();

    const screen = await open(MessageCenterPage);

    expect(screen.text()).toContain('暂无消息');
  });

  it('标为已读后刷新，仍显示最近 100 条', async () => {
    serve(unread);
    const screen = await open(MessageCenterPage);
    backend.on('POST /system/message/:id/read', () => {
      serve({ ...unread, readTime: '2027-01-01 10:00:00' });
      return ok();
    });

    await screen.click('标为已读');

    expect(backend.last('POST /system/message/:id/read').params.id).toBe('1');
    expect(items()).toMatchObject([{ unread: false, buttons: ['删除消息'] }]);
    expect(backend.last('GET /system/message/list').query).toMatchObject({ pageSize: '100' });
  });

  it('全部标为已读', async () => {
    serve(unread, { ...unread, messageId: 2 });
    const screen = await open(MessageCenterPage);
    backend.on('POST /system/message/read-all', () => {
      serve(message(1, 'info'), message(2, 'info'));
      return ok();
    });

    await screen.click('全部标为已读');

    expect(items().map((item) => item.unread)).toEqual([false, false]);
  });

  it('确认后删除消息，取消时不删除', async () => {
    serve(message(1, 'info'), message(2, 'info'));
    const screen = await open(MessageCenterPage);
    backend.on('DELETE /system/message/:ids', () => {
      serve(message(2, 'info'));
      return ok();
    });

    await screen.click('删除消息');
    expect(document.querySelector('.el-popconfirm')?.textContent).toContain('确认删除这条消息？');
    await screen.click('No');
    expect(backend.calls('DELETE /system/message/:ids')).toEqual([]);

    await screen.click('删除消息');
    await screen.click('Yes');

    expect(backend.last('DELETE /system/message/:ids').params.ids).toBe('1');
    expect(items()).toHaveLength(1);
  });

  it('操作失败时显示原因，列表不变', async () => {
    serve(unread);
    backend.on('POST /system/message/:id/read', fail('消息不存在'));
    const screen = await open(MessageCenterPage);

    await screen.click('标为已读');

    expect(messages()).toEqual(['消息不存在']);
    expect(items()).toMatchObject([{ unread: true }]);
  });
});
