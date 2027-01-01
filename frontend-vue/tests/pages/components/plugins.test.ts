import { resolveDirective, withDirectives } from 'vue';
import download from '@/plugins/download';
import modal from '@/plugins/modal';
import { open, TOKEN } from '../../support/app';
import { backend, fail, httpError, offline, ok, withHeaders } from '../../support/backend';
import { downloads } from '../../support/browser';
import { loadingClosed, messages, settle } from '../../support/screen';

const openPage = (template: () => unknown = () => h('div')) => open({ render: template } as never);
const copyText = () => resolveDirective('copyText')!;
const hasRoles = () => resolveDirective('hasRoles')!;

describe('下载', () => {
  const file = new Blob(['内容'], { type: 'application/octet-stream' });
  beforeEach(async () => void (await openPage()));

  describe.each([
    ['存储文件', 'GET /resource/oss/download/7', () => download.oss(7), '报表.xlsx'],
    ['压缩包', 'GET /example/export', () => download.zip('/example/export', '代码.zip'), '代码.zip']
  ])('%s', (_title, route, run, fileName) => {
    it('保存为文件，下载过程中显示提示', async () => {
      let busy = '';
      backend.on(route, () => {
        busy = document.querySelector('.el-loading-text')!.textContent!;
        return withHeaders(file, { 'download-filename': encodeURIComponent('报表.xlsx') })();
      });

      await run();
      await settle();

      expect(backend.last(route).headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect(downloads.map(({ name }) => name)).toEqual([fileName]);
      expect(await downloads[0].blob.text()).toBe('内容');
      expect(busy).toBe('正在下载数据，请稍候');
      await loadingClosed();
    });

    it.each([
      ['后端拒绝', () => new Blob([JSON.stringify(fail('文件不存在'))], { type: 'application/json' }), '文件不存在'],
      ['没有权限', () => new Blob([JSON.stringify({ code: 403 })], { type: 'application/json' }), '当前操作没有权限'],
      ['没有说明原因', () => new Blob(['{"code":999}'], { type: 'application/json' }), '系统未知错误，请反馈给管理员'],
      ['应答无法识别', () => new Blob(['<html>'], { type: 'application/json' }), '下载文件出现错误，请联系管理员！'],
      ['网络中断', offline, '下载文件出现错误，请联系管理员！'],
      ['网关错误', httpError(502), '下载文件出现错误，请联系管理员！']
    ])('%s时提示原因，不保存文件', async (_case, reply, message) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      backend.on(route, reply);

      await run();
      await settle();

      expect(messages()).toEqual([message]);
      expect(downloads).toEqual([]);
      await loadingClosed();
    });
  });

  it('后端没有返回文件名时提示，不保存为 undefined', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    backend.on('GET /resource/oss/download/7', withHeaders(file, {}));

    await download.oss(7);
    await settle();

    expect(messages()).toEqual(['下载失败：服务端未返回文件名']);
    expect(downloads).toEqual([]);
  });
});

describe('提示', () => {
  beforeEach(async () => void (await openPage()));
  const kind = (selector: string, prefix: string) =>
    [...document.querySelectorAll(selector)].map((item) => [...item.classList].find((name) => name.startsWith(prefix))?.slice(prefix.length));

  it('顶部消息', async () => {
    modal.msg('普通');
    modal.msgSuccess('成功');
    modal.msgWarning('警告');
    modal.msgError('错误');
    await settle();

    expect(messages()).toEqual(['普通', '成功', '警告', '错误']);
    expect(kind('.el-message', 'el-message--')).toEqual(['info', 'success', 'warning', 'error']);
  });

  it('右上角通知', async () => {
    modal.notify('普通');
    modal.notifySuccess('成功');
    modal.notifyWarning('警告');
    modal.notifyError('错误');
    await settle();

    expect([...document.querySelectorAll('.el-notification__content')].map((item) => item.textContent)).toEqual(['普通', '成功', '警告', '错误']);
    expect(kind('.el-notification__icon', 'el-notification--')).toEqual(['info', 'success', 'warning', 'error']);
  });

  it.each([
    ['alert', undefined],
    ['alertSuccess', 'success'],
    ['alertWarning', 'warning'],
    ['alertError', 'error']
  ] as const)('弹出提示 %s', async (method, type) => {
    modal[method]('内容');
    await settle();

    const box = document.querySelector('.el-message-box')!;
    expect(box.querySelector('.el-message-box__title')!.textContent!.trim()).toBe('系统提示');
    expect(box.querySelector('.el-message-box__message')!.textContent).toBe('内容');
    expect(kind('.el-message-box__status', 'el-message-box-icon--')).toEqual(type ? [type] : []);
  });

  it('确认和输入', async () => {
    const press = async (name: string) => {
      const button = [...document.querySelectorAll<HTMLElement>('.el-message-box button')].find((item) => item.textContent!.trim() === name)!;
      button.click();
      await settle();
    };
    const confirmed = modal.confirm('确定吗？');
    await settle();
    await press('确定');
    expect(await confirmed).toBe('confirm');

    const answer = modal.prompt('名称');
    await settle();
    const input = document.querySelector<HTMLInputElement>('.el-message-box input')!;
    input.value = '张三';
    input.dispatchEvent(new Event('input'));
    await press('确定');
    expect(await answer).toMatchObject({ value: '张三' });
  });
});

describe('复制指令', () => {
  let copied: string[];
  const copying = (result = true) => {
    copied = [];
    document.execCommand = () => {
      const { value, selectionStart, selectionEnd } = document.querySelector('textarea')!;
      copied.push(value.slice(selectionStart, selectionEnd));
      return result;
    };
  };
  const openCopy = async () => {
    const text = ref('第一段');
    const done: string[] = [];
    await openPage(() =>
      h('div', [
        h('p', { class: 'selected' }, '页面文字'),
        withDirectives(h('button', { class: 'copy' }, '复制'), [
          [copyText(), (value: string) => done.push(value), 'callback'],
          [copyText(), text.value]
        ])
      ])
    );
    return { text, done, button: document.querySelector<HTMLElement>('.copy')! };
  };

  it('复制当前内容并通知页面，内容改变后复制新的内容', async () => {
    copying();
    const { text, done, button } = await openCopy();

    button.click();
    text.value = '第二段';
    await settle();
    button.click();

    expect(copied).toEqual(['第一段', '第二段']);
    expect(done).toEqual(['第一段', '第二段']);
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('复制后恢复用户原来选中的文字和焦点', async () => {
    copying();
    // 浏览器选中文本框时焦点随之移入，页面上原来选中的文字被取消；jsdom 不会
    const { select } = HTMLTextAreaElement.prototype;
    vi.spyOn(HTMLTextAreaElement.prototype, 'select').mockImplementation(function (this: HTMLTextAreaElement) {
      document.getSelection()!.removeAllRanges();
      this.focus();
      select.call(this);
    });
    const { button } = await openCopy();

    button.focus();
    button.click();
    expect(document.activeElement).toBe(button);

    button.blur();
    document.getSelection()!.selectAllChildren(document.querySelector('.selected')!);
    button.click();
    expect(document.getSelection()!.toString()).toBe('页面文字');
  });

  it('浏览器拒绝复制时提示，不通知页面已复制', async () => {
    copying(false);
    const { done, button } = await openCopy();

    button.click();
    await settle();

    expect(done).toEqual([]);
    expect(messages()).toEqual(['复制失败，请手动复制']);
  });
});

describe('角色指令', () => {
  const show = async (roles: string[], required: unknown) => {
    await open({ render: () => h('div', withDirectives(h('button', '审核'), [[hasRoles(), required]])) }, { roles });
    return document.querySelector('button') !== null;
  };

  it.each([
    [['auditor'], ['auditor', 'editor'], true],
    [['guest'], ['auditor', 'editor'], false],
    [[], ['auditor'], false],
    [['superadmin'], ['auditor'], true],
    [['admin'], ['auditor'], true]
  ])('角色 %j 访问需要 %j 的按钮', async (roles, required, visible) => {
    expect(await show(roles, required)).toBe(visible);
  });
});

it('权限不足的按钮同样不显示', async () => {
  const hasPermi = () => resolveDirective('hasPermi')!;
  await open(
    { render: () => h('div', withDirectives(h('button', '新增'), [[hasPermi(), ['system:post:add']]])) },
    { permissions: ['system:post:list'] }
  );

  expect(document.querySelector('button')).toBeNull();
});
