import Editor from '@/components/Editor/index.vue';
import { open } from '../../support/app';
import { backend, fail, offline, ok } from '../../support/backend';
import { loadingClosed, messages, settle } from '../../support/screen';

const MB = 1024 * 1024;
const image = (type = 'image/png', size = 10) => {
  const created = new File(['x'], 'a.png', { type });
  Object.defineProperty(created, 'size', { value: size });
  return created;
};
const content = () => document.querySelector<HTMLElement>('.ql-editor')!;
const openWith = async (value: string | undefined, props: object = {}) => {
  const model = ref(value);
  const screen = await open({
    render: () => h('div', h(Editor, { ...props, modelValue: model.value, 'onUpdate:modelValue': (next: string) => (model.value = next) }))
  });
  return { screen, model };
};
const pressImage = () => {
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
  document.querySelector<HTMLElement>('.ql-toolbar .ql-image')!.click();
  return click;
};

describe('富文本编辑器', () => {
  it('显示并更新表单内容', async () => {
    const { model } = await openWith('<p>旧内容</p>');
    expect(content().textContent).toBe('旧内容');

    content().innerHTML = '<p>新内容</p>';
    await settle();
    expect(model.value).toBe('<p>新内容</p>');

    model.value = '<p>来自表单</p>';
    await settle();
    expect(content().textContent).toBe('来自表单');

    model.value = undefined;
    await settle();
    expect(content().textContent).toBe('');
  });

  it('可以设置高度和只读', async () => {
    await openWith('<p>内容</p>', { height: 200, minHeight: 0, readOnly: true });

    const { style } = document.querySelector<HTMLElement>('.ql-container')!;
    expect([style.height, style.minHeight]).toEqual(['200px', '']);
    expect(content().getAttribute('contenteditable')).toBe('false');
  });

  it('高度为 0 时由内容决定', async () => {
    await openWith('', { height: 0 });

    const { style } = document.querySelector<HTMLElement>('.ql-container')!;
    expect([style.height, style.minHeight]).toEqual(['', '400px']);
  });

  describe('插入图片', () => {
    // 组件本身不控制权限，由使用它的页面负责
    beforeEach(() => backend.guardedBy(['system:oss:upload']));

    it('选择后上传，并把图片地址插入到光标处', async () => {
      let busy = '';
      backend.on('POST /resource/oss/upload', async () => {
        await nextTick();
        busy = document.querySelector('.el-loading-text')?.textContent ?? '';
        return ok({ url: 'https://oss/a.png' });
      });
      const { screen, model } = await openWith('<p>正文</p>');
      expect(pressImage()).toHaveBeenCalledOnce();

      await screen.chooseFile(image('image/jpeg', 5 * MB));

      expect(busy).toBe('正在上传文件，请稍候...');
      await loadingClosed();
      expect(model.value).toContain('<img src="https://oss/a.png">');
      // 连续插入时排在前一张之后
      backend.on('POST /resource/oss/upload', ok({ url: 'https://oss/b.png' }));
      await screen.chooseFile(image());
      expect([...content().querySelectorAll('img')].map((item) => item.getAttribute('src'))).toEqual(['https://oss/a.png', 'https://oss/b.png']);
    });

    it('选中已有图片时仍可以插入新图片', async () => {
      await openWith('<p><img src="https://oss/old.png"></p>');
      document.querySelector('.ql-toolbar .ql-image')!.classList.add('ql-active');

      expect(pressImage()).toHaveBeenCalledOnce();
    });

    it.each([
      [image('image/gif'), '图片格式错误!'],
      [image('image/png', 5 * MB + 1), '上传文件大小不能超过 5 MB!']
    ])('不符合要求的图片不上传 %#', async (file, message) => {
      const { screen } = await openWith('');

      await screen.chooseFile(file);

      expect(messages()).toEqual([message]);
      expect(backend.calls()).toEqual([]);
    });

    it('大小限制为 0 时不限制', async () => {
      backend.on('POST /resource/oss/upload', ok({ url: 'https://oss/a.png' }));
      const { screen } = await openWith('', { fileSize: 0 });

      await screen.chooseFile(image('image/png', 50 * MB));

      expect(content().querySelectorAll('img')).toHaveLength(1);
    });

    it.each([
      ['后端拒绝', fail('存储空间不足'), '存储空间不足'],
      ['没有说明原因', { code: 500 }, '图片插入失败'],
      ['网络中断', offline, '上传文件失败']
    ])('%s时提示，内容不变', async (_case, reply, message) => {
      backend.on('POST /resource/oss/upload', reply);
      const { screen, model } = await openWith('<p>正文</p>');

      await screen.chooseFile(image());

      expect(messages()).toEqual([message]);
      expect(model.value).toBe('<p>正文</p>');
      await loadingClosed();
    });

    it('使用 base64 格式时由编辑器读取图片，不上传', async () => {
      await openWith('', { type: 'base64' });
      expect(document.querySelector('.editor-img-uploader')).toBeNull();

      expect(pressImage()).toHaveBeenCalledOnce();
      expect(backend.calls()).toEqual([]);
    });
  });
});
