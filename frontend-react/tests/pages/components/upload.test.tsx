import { Form, type FormInstance } from 'antd';
import FileUpload from '@/components/FileUpload';
import ImageUpload from '@/components/ImageUpload';
import { open, TOKEN } from '../../support/app';
import { backend, fail, offline, ok } from '../../support/backend';
import { appears } from '../../support/form';
import { messages, settle } from '../../support/screen';

const MB = 1024 * 1024;
const file = (name: string, size = 10, type = '') => {
  const created = new File(['x'], name, { type });
  Object.defineProperty(created, 'size', { value: size });
  return created;
};
const stored = (ossId: string) => ({ ossId, fileName: `2027/${ossId}.png`, originalName: `原名${ossId}.png`, url: `https://oss/${ossId}.png` });
const LIST = 'GET /resource/oss/listByIds/:ids';
const UPLOAD = 'POST /resource/oss/upload';

describe.each([
  {
    title: '文件上传',
    component: FileUpload,
    name: '文件',
    unit: '个文件',
    good: 'a.PDF',
    other: 'b.docx',
    types: 'doc/docx/xls/xlsx/ppt/pptx/txt/pdf',
    bad: 'a.exe',
    format: '格式文件'
  },
  {
    title: '图片上传',
    component: ImageUpload,
    name: '图片',
    unit: '张图片',
    good: 'a.PNG',
    other: 'b.jpg',
    types: 'png/jpg/jpeg',
    bad: 'a.gif',
    format: '图片格式文件'
  }
])('$title', ({ component: Component, name, unit, good, other, types, bad, format }) => {
  const isFile = Component === FileUpload;
  let form: FormInstance;
  /** 表单中的用法：组件作为表单字段，只保存编号。 */
  const openWith = async (value?: string | null, props: object = {}) => {
    const Page = () => (
      <Form ref={(instance) => void (form = instance as FormInstance)} initialValues={{ files: value }}>
        <Form.Item name="files">
          <Component {...props} />
        </Form.Item>
      </Form>
    );
    return open(Page);
  };
  const value = () => form.getFieldValue('files');
  const change = async (next?: string) => {
    form.setFieldValue('files', next);
    await settle();
  };
  const items = () => [...document.querySelectorAll('.ant-upload-list-item')];
  const files = () =>
    items().map((item) => (isFile ? item.querySelector('.ant-upload-list-item-name')!.textContent : item.querySelector('img')?.getAttribute('src')));
  const removeButtons = () => items().map((item) => item.querySelector<HTMLElement>('button[title="删除文件"]')!);
  const remove = async (index: number) => {
    removeButtons()[index].click();
    await settle();
  };
  const shown = (ossId: string) => (isFile ? `原名${ossId}.png` : `https://oss/${ossId}.png`);
  const input = () => document.querySelector<HTMLInputElement>('input[type="file"]');
  /** 一份等待中的应答，由用例决定何时返回。 */
  const pending = (route: string) => {
    const answers: ((reply: unknown) => Promise<void>)[] = [];
    backend.on(
      route,
      () =>
        new Promise((resolve) =>
          answers.push(async (reply) => {
            resolve(reply);
            await settle();
          })
        )
    );
    return answers;
  };
  const busy = () => messages().includes(`正在上传${name}，请稍候...`);

  it('上传后把编号写入表单，多个编号用逗号分隔', async () => {
    let number = 0;
    let waiting: unknown;
    backend.on(UPLOAD, async () => {
      waiting = await appears(busy);
      number++;
      return ok(stored(String(number)));
    });
    const screen = await openWith(undefined);
    expect(screen.text()).toContain(`请上传大小不超过 5MB，格式为 ${types} 的${name}`);

    await screen.chooseFile(file(good));
    expect(value()).toBe('1');
    await screen.chooseFile(file(other, 5 * MB));

    expect(value()).toBe('1,2');
    expect(files()).toEqual(isFile ? [good, other] : [shown('1'), shown('2')]);
    expect(waiting).toBe(true);
    expect(busy()).toBe(false);
    const [request] = backend.calls(UPLOAD);
    expect(request.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect((request.body as FormData).get('file')).toMatchObject({ name: good });
    // 刚上传的文件不需要再查询
    expect(backend.calls(LIST)).toEqual([]);
  });

  it('一次选择多个，按选择的顺序保存；全部结束后才关闭提示', async () => {
    const answers = pending(UPLOAD);
    const screen = await openWith('');
    void screen.chooseFile(file(good), file(other));
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    expect(input()!.disabled).toBe(true);

    void answers[1](ok(stored('2')));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(busy()).toBe(true);

    await answers[0](ok(stored('1')));
    expect(busy()).toBe(false);
    expect(value()).toBe('1,2');
    expect(input()!.disabled).toBe(false);
  });

  it('部分失败时保留成功的文件', async () => {
    let number = 0;
    backend.on(UPLOAD, () => (++number === 1 ? fail('文件损坏') : ok(stored('2'))));
    const screen = await openWith('');

    await screen.chooseFile(file(good), file(other), file(bad));

    expect(messages()).toEqual([`文件格式不正确，请上传 ${types} ${format}`, '文件损坏']);
    expect(value()).toBe('2');
  });

  it.each(['', '9'])('上传期间表单内容变为“%s”时，不再写入', async (next) => {
    const answers = pending(UPLOAD);
    backend.on(LIST, (request) => ok([stored(request.params.ids)]));
    const screen = await openWith('1');
    void screen.chooseFile(file(good));
    await vi.waitFor(() => expect(answers).toHaveLength(1));

    form.setFieldValue('files', next);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await answers[0](ok(stored('2')));

    expect(value()).toBe(next);
    expect(busy()).toBe(false);
  });

  it.each([
    [bad, 10, `文件格式不正确，请上传 ${types} ${format}`],
    ['README', 10, `文件格式不正确，请上传 ${types} ${format}`],
    [types.split('/')[0], 10, `文件格式不正确，请上传 ${types} ${format}`],
    [`a,b.${good.split('.')[1]}`, 10, '文件名不能包含英文逗号'],
    [good, 5 * MB + 1, `上传${name}大小不能超过 5MB`]
  ])('不能上传 %s（%i 字节）', async (fileName, size, message) => {
    const screen = await openWith('');

    await screen.chooseFile(file(fileName, size));

    expect(messages()).toEqual([message]);
    expect(backend.calls()).toEqual([]);
    expect([files(), value()]).toEqual([[], '']);
  });

  it('可以设置类型、大小和提示；大小为 0 时不限制', async () => {
    backend.on(UPLOAD, ok(stored('1')));
    const screen = await openWith('', { fileType: ['.ZIP', ''], fileSize: 0 });
    expect(screen.text()).toContain(`请上传格式为 zip 的${name}`);
    expect(input()!.accept).toBe('.zip');

    await screen.chooseFile(file('a.zip', 500 * MB));

    expect(value()).toBe('1');
  });

  it('可以不显示提示', async () => {
    const screen = await openWith('', { showTip: false });

    expect(screen.text()).not.toContain('请上传');
  });

  it('不能超过数量上限；达到上限后不能再选择', async () => {
    backend.on(LIST, ok([stored('1')])).on(UPLOAD, ok(stored('2')));
    const screen = await openWith('1', { limit: 2 });

    await screen.chooseFile(file(good), file(other));
    expect(messages()).toEqual([`最多上传 2 ${unit}`]);
    expect(backend.calls(UPLOAD)).toEqual([]);

    await screen.chooseFile(file(good));
    expect(value()).toBe('1,2');
    expect(screen.find('.ant-upload-select')).toBeUndefined();
  });

  it.each([
    ['后端拒绝', fail('文件类型不允许'), '文件类型不允许'],
    ['应答中没有编号', ok({}), `上传${name}响应格式错误`],
    ['网络中断', offline, '后端接口连接异常']
  ])('%s时只提示一次，已有的保持不变', async (_case, reply, message) => {
    backend.on(LIST, ok([stored('1')])).on(UPLOAD, reply);
    const screen = await openWith('1');

    await screen.chooseFile(file(good));

    expect(messages()).toEqual([message]);
    expect([value(), files()]).toEqual(['1', [shown('1')]]);
  });

  describe('已有内容', () => {
    it('按编号显示，没有原始名称时用存储名称', async () => {
      backend.on(LIST, ok([stored('1'), { ...stored('2'), originalName: '' }]));

      await openWith(' 1, 2 ,');

      expect(backend.last(LIST).params.ids).toBe('1,2');
      expect(files()).toEqual([shown('1'), isFile ? '2027/2.png' : 'https://oss/2.png']);
    });

    it('表单内容改变时只读取新的文件，晚到的结果不影响当前内容；清空时移除', async () => {
      const answers = pending('GET /resource/oss/listByIds/1');
      backend.on('GET /resource/oss/listByIds/2', ok([stored('2')]));
      void openWith('1');
      await vi.waitFor(() => expect(answers).toHaveLength(1));

      form.setFieldValue('files', '2');
      await new Promise((resolve) => setTimeout(resolve, 20));
      await answers[0](ok([stored('1')]));
      expect(files()).toEqual([shown('2')]);

      await change('2,1');
      expect(files()).toEqual([shown('2'), shown('1')]);
      expect(backend.calls(LIST)).toHaveLength(2);

      await change();
      expect(files()).toEqual([]);
    });

    it('读取完成前不能上传；清空后可以立即上传', async () => {
      const answers = pending(LIST);
      void openWith('1');
      await vi.waitFor(() => expect(answers).toHaveLength(1));
      expect(input()!.disabled).toBe(true);

      form.setFieldValue('files', '');
      await vi.waitFor(() => expect(input()!.disabled).toBe(false));

      await answers[0](ok([stored('1')]));
      expect(files()).toEqual([]);
    });

    it('读取失败或文件已不存在时以编号显示，继续上传不会丢失原有的编号', async () => {
      backend.on(LIST, fail('读取失败')).on(UPLOAD, ok(stored('3')));
      const screen = await openWith('1,2');
      expect(messages()).toEqual(['读取失败']);
      if (isFile) expect(files()).toEqual(['1', '2']);
      expect(items()).toHaveLength(2);

      await screen.chooseFile(file(good));

      expect(value()).toBe('1,2,3');
    });

    it('删除时同时删除存储的文件；删除失败时保留', async () => {
      backend.on(LIST, ok([stored('1'), stored('2')])).on('DELETE /resource/oss/:id');
      await openWith('1,2');

      await remove(0);
      expect(backend.last('DELETE /resource/oss/:id').params.id).toBe('1');
      expect([value(), files()]).toEqual(['2', [shown('2')]]);

      backend.on('DELETE /resource/oss/:id', fail('文件正在使用'));
      await remove(0);
      expect(messages()).toEqual(['文件正在使用']);
      expect([value(), files()]).toEqual(['2', [shown('2')]]);
    });

    it('连续删除两个文件', async () => {
      const answers = pending('DELETE /resource/oss/:id');
      backend.on(LIST, ok([stored('1'), stored('2'), stored('3')]));
      await openWith('1,2,3');
      const [first, second] = removeButtons();
      first.click();
      second.click();
      await vi.waitFor(() => expect(answers).toHaveLength(2));

      await answers[0](ok());
      await answers[1](ok());

      expect(value()).toBe('3');
    });

    it('禁用时只显示内容，不能选择和删除', async () => {
      backend.on(LIST, ok([stored('1')]));

      const screen = await openWith('1', { disabled: true });

      expect(files()).toEqual([shown('1')]);
      expect(screen.text()).not.toMatch(/选取文件|请上传/);
      expect(screen.find('[aria-label="选择图片"]')).toBeUndefined();
      expect(removeButtons()).toEqual([null]);
    });
  });
});

it.each([
  ['photo', 'image/jpeg', ['jpg']],
  ['icon', 'image/svg+xml', ['svg']],
  ['photo', 'image/png', ['png']]
])('文件名 %s 没有扩展名时，按图片类型 %s 判断', async (fileName, type, fileType) => {
  backend.on(UPLOAD, ok(stored('1')));
  const screen = await open(ImageUpload, { props: { fileType } });

  await screen.chooseFile(file(fileName, 10, type));

  expect(backend.calls(UPLOAD)).toHaveLength(1);
});

it('点击图片放大查看，可以关闭', async () => {
  backend.on(LIST, ok([stored('1')]));
  const screen = await open(ImageUpload, { props: { value: '1' } });

  await screen.press('.ant-upload-list-item [title="预览文件"]');
  expect(document.querySelector('.ant-image-preview img')!.getAttribute('src')).toBe('https://oss/1.png');

  await screen.press('.ant-image-preview-close');
  expect(document.querySelector('.ant-image-preview')).toBeNull();
});
