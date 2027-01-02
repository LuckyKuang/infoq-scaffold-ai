import { afterEach, describe, expect, it, vi } from 'vitest';
import { message, Modal, notification } from 'antd';
import modal from '@/utils/modal';

describe('utils/modal', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('maps string notifications to title', () => {
    const successSpy = vi.spyOn(notification, 'success').mockImplementation(() => {
      return {
        then: undefined
      } as never;
    });

    modal.notifySuccess('操作成功');

    expect(successSpy).toHaveBeenCalledWith({
      title: '操作成功'
    });
  });

  it('passes title notifications through directly', () => {
    const errorSpy = vi.spyOn(notification, 'error').mockImplementation(() => {
      return {
        then: undefined
      } as never;
    });

    modal.notifyError({
      title: '请求失败',
      description: '服务不可用',
      duration: 3
    });

    expect(errorSpy).toHaveBeenCalledWith({
      title: '请求失败',
      description: '服务不可用',
      duration: 3
    });
  });

  it('keeps explicit title untouched', () => {
    const warningSpy = vi.spyOn(notification, 'warning').mockImplementation(() => {
      return {
        then: undefined
      } as never;
    });

    modal.notifyWarning({
      title: '消息',
      description: '实时通知'
    });

    expect(warningSpy).toHaveBeenCalledWith({
      title: '消息',
      description: '实时通知'
    });
  });

  const spy = (target: object, method: string) => vi.spyOn(target as Record<string, () => unknown>, method).mockImplementation(() => vi.fn());

  it('shows plain text for strings, errors and empty values', () => {
    const shown = ['info', 'error', 'success', 'warning'].map((kind) => spy(message, kind));

    modal.msg('a');
    modal.msgError(new Error('失败'));
    modal.msgSuccess(1);
    modal.msgWarning(null);

    expect(shown.map((each) => each.mock.calls[0])).toEqual([['a'], ['失败'], ['1'], ['']]);
  });

  it.each([
    ['alert', 'info'],
    ['alertError', 'error'],
    ['alertSuccess', 'success'],
    ['alertWarning', 'warning']
  ] as const)('%s opens a titled dialog', (method, kind) => {
    const shown = spy(Modal, kind);
    modal[method]('内容');
    expect(shown).toHaveBeenCalledWith({ title: '系统提示', content: '内容' });
  });

  it.each(['info', 'error', 'success', 'warning'] as const)('accepts text or options for %s notifications', (kind) => {
    const shown = spy(notification, kind);
    const notify = { info: modal.notify, error: modal.notifyError, success: modal.notifySuccess, warning: modal.notifyWarning }[kind];
    notify('标题');
    notify({ title: '标题', description: '说明' });
    expect(shown.mock.calls).toEqual([[{ title: '标题' }], [{ title: '标题', description: '说明' }]]);
  });

  it('keeps one loading message and closes it', () => {
    const close = [vi.fn(), vi.fn()];
    const shown = spy(message, 'open').mockReturnValueOnce(close[0]).mockReturnValueOnce(close[1]);
    const destroy = spy(message, 'destroy');

    modal.loading();
    modal.loading('导入中');
    expect(shown).toHaveBeenNthCalledWith(1, expect.objectContaining({ content: '处理中...' }));
    expect(shown).toHaveBeenNthCalledWith(2, expect.objectContaining({ content: '导入中' }));
    expect([close[0].mock.calls.length, close[1].mock.calls.length]).toEqual([1, 0]);

    modal.closeLoading();
    modal.closeLoading();
    expect(close[1]).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledWith('global-loading');
  });
});
