import { Form, type FormInstance } from 'antd';
import Editor from '@/components/Editor';
import { open } from '../../support/app';
import { backend, fail, offline, ok } from '../../support/backend';
import { appears } from '../../support/form';
import { messages, settle } from '../../support/screen';

const MB = 1024 * 1024;
const image = (type = 'image/png', size = 10) => {
  const created = new File(['x'], 'a.png', { type });
  Object.defineProperty(created, 'size', { value: size });
  return created;
};
const content = () => document.querySelector<HTMLElement>('.ql-editor')!;

let form: FormInstance;
function Page({ value, ...props }: { value?: string | null } & Parameters<typeof Editor>[0]) {
  return (
    <Form ref={(instance) => void (form = instance as FormInstance)} initialValues={{ content: value }}>
      <Form.Item name="content">
        <Editor {...props} />
      </Form.Item>
    </Form>
  );
}
const openWith = (value: string | null | undefined, props: object = {}) => open(Page, { props: { value, ...props } });
const pressImage = () => {
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
  document.querySelector<HTMLElement>('.ql-toolbar .ql-image')!.click();
  return click;
};

describe('富文本编辑器', () => {
  it('显示并更新表单内容', async () => {
    await openWith('<p>旧内容</p>');
    expect(content().textContent).toBe('旧内容');
    expect(form.isFieldsTouched()).toBe(false);

    content().innerHTML = '<p>新内容</p>';
    await settle();
    expect(form.getFieldValue('content')).toBe('<p>新内容</p>');

    form.setFieldValue('content', '<p>来自<strong>表单</strong></p>');
    await settle();
    expect(content().innerHTML).toBe('<p>来自<strong>表单</strong></p>');

    form.setFieldValue('content', undefined);
    await settle();
    expect(content().textContent).toBe('');
  });

  it('输入时不重新设置内容，光标位置不变', async () => {
    await openWith('<p>旧内容</p>');
    const paragraph = content().firstElementChild;

    paragraph!.textContent = '旧内容。';
    await settle();

    expect(content().firstElementChild).toBe(paragraph);
  });

  it('没有内容时显示提示文字', async () => {
    await openWith(null);

    expect(content().dataset.placeholder).toBe('请输入内容');
    expect(content().classList).toContain('ql-blank');
  });

  it('Vue 端写的列表、颜色和字号可以原样打开', async () => {
    const html = [
      '<h2>安排</h2>',
      '<ol><li data-list="bullet"><span class="ql-ui" contenteditable="false"></span>周五</li></ol>',
      '<p class="ql-align-center"><span class="ql-size-large" style="color: rgb(230, 0, 0);">注意</span></p>',
      '<p><img src="https://oss/a.png"></p>'
    ].join('');

    await openWith(html);

    const original = document.createElement('div');
    original.innerHTML = html;
    // 属性的先后顺序可能不同
    expect([...content().children].map((block, index) => (block.isEqualNode(original.children[index]) ? '相同' : block.outerHTML))).toEqual(
      Array(4).fill('相同')
    );
  });

  it('打开时不运行内容中的脚本', async () => {
    await openWith('<p>正文<img src="x" onerror="alert(1)"><script>alert(1)</script></p>');

    // 脚本只剩下文字
    expect(content().innerHTML).toBe('<p>正文<img src="x">alert(1)</p>');
  });

  it('提供与 Vue 端相同的工具', async () => {
    await openWith('');

    const tools = [...document.querySelectorAll('.ql-toolbar .ql-formats > *')].map((tool) =>
      [tool.className.match(/ql-(?!picker\b|color-picker|icon-picker)[\w-]+/)![0].slice(3), (tool as HTMLButtonElement).value]
        .filter(Boolean)
        .join(':')
    );
    expect([...new Set(tools)]).toEqual([
      ...['bold', 'italic', 'underline', 'strike', 'blockquote', 'code-block', 'list:ordered', 'list:bullet', 'indent:-1', 'indent:+1'],
      ...['size', 'header', 'color', 'background', 'align', 'clean', 'link', 'image', 'video']
    ]);
    const choices = (name: string) =>
      [...document.querySelectorAll(`.ql-toolbar span.ql-${name} .ql-picker-item`)].map((item) => item.getAttribute('data-value'));
    expect(choices('size')).toEqual(['small', null, 'large', 'huge']);
    expect(choices('header')).toEqual(['1', '2', '3', '4', '5', '6', null]);
  });

  it('可以设置高度和只读', async () => {
    await openWith('<p>内容</p>', { height: 200, minHeight: 0, readOnly: true });

    const { style } = document.querySelector<HTMLElement>('.ql-container')!;
    expect([style.height, style.minHeight]).toEqual(['200px', '']);
    expect(content().getAttribute('contenteditable')).toBe('false');
  });

  it('默认可以编辑；高度为 0 时由内容决定', async () => {
    await openWith('', { height: 0 });

    const { style } = document.querySelector<HTMLElement>('.ql-container')!;
    expect([style.height, style.minHeight]).toEqual(['', '400px']);
    expect(content().getAttribute('contenteditable')).toBe('true');
  });

  describe('插入图片', () => {
    it('选择后上传，并把图片地址插入到光标处', async () => {
      let busy: unknown;
      backend.on('POST /resource/oss/upload', async () => {
        busy = await appears(() => messages().includes('正在上传文件，请稍候...'));
        return ok({ url: 'https://oss/a.png' });
      });
      const screen = await openWith('<p>正文</p>');
      expect(pressImage()).toHaveBeenCalledOnce();

      await screen.chooseFile(image('image/jpeg', 5 * MB));

      expect(busy).toBe(true);
      expect((backend.last('POST /resource/oss/upload').body.get('file') as File).name).toBe('a.png');
      expect(messages()).toEqual([]);
      expect(form.getFieldValue('content')).toContain('<img src="https://oss/a.png">');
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
      const screen = await openWith('');

      await screen.chooseFile(file);

      expect(messages()).toEqual([message]);
      expect(backend.calls()).toEqual([]);
    });

    it('大小限制为 0 时不限制', async () => {
      backend.on('POST /resource/oss/upload', ok({ url: 'https://oss/a.png' }));
      const screen = await openWith('', { fileSize: 0 });

      await screen.chooseFile(image('image/png', 50 * MB));

      expect(content().querySelectorAll('img')).toHaveLength(1);
    });

    it.each([
      ['后端拒绝', fail('存储空间不足'), '存储空间不足'],
      ['网络中断', offline, '后端接口连接异常']
    ])('%s时只提示一次，内容不变', async (_case, reply, message) => {
      backend.on('POST /resource/oss/upload', reply);
      const screen = await openWith('<p>正文</p>');

      await screen.chooseFile(image());

      expect(messages()).toEqual([message]);
      expect(form.getFieldValue('content')).toBe('<p>正文</p>');
    });
  });
});
