import FileUpload from '@/components/FileUpload/index.vue';
import ImageUpload from '@/components/ImageUpload/index.vue';
import { open, TOKEN } from '../../support/app';
import { backend, fail, offline, ok } from '../../support/backend';
import { loadingClosed, messages, settle } from '../../support/screen';

const MB = 1024 * 1024;
const file = (name: string, size = 10, type = '') => {
  const created = new File(['x'], name, { type });
  Object.defineProperty(created, 'size', { value: size });
  return created;
};
const stored = (ossId: string, name = `${ossId}.txt`) => ({ ossId, fileName: `2027/${name}`, originalName: name, url: `https://oss/${name}` });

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
])('$title', ({ component, name, unit, good, other, types, bad, format }) => {
  /** 表单中的用法：组件与表单字段双向绑定。 */
  const openWith = async (value: string | undefined, props: object = {}) => {
    const model = ref(value);
    const screen = await open({
      render: () => h(component, { ...props, modelValue: model.value, 'onUpdate:modelValue': (next: string) => (model.value = next) })
    });
    const files = () =>
      [...document.querySelectorAll('.el-upload-list__item')].map(
        (item) => item.querySelector('.el-upload-list__item-file-name')?.textContent ?? item.querySelector('img')?.getAttribute('src')
      );
    const remove = async (index: number) => {
      document
        .querySelectorAll<HTMLElement>('.el-upload-list__item .el-icon--close, .el-upload-list__item .el-upload-list__item-delete')
        [index].click();
      await settle();
    };
    return { screen, model, files, remove };
  };
  // 组件本身不控制权限，由使用它的页面负责
  beforeEach(() => backend.guardedBy(['system:oss:upload', 'system:oss:remove']));

  const uploads = () => backend.calls('POST /resource/oss/upload');
  const shown = (ossId: string, file = `${ossId}.txt`) => (component === FileUpload ? file : `https://oss/${file}`);

  it('上传后把编号写入表单，多个编号用逗号分隔', async () => {
    let number = 0;
    let busy = '';
    backend.on('POST /resource/oss/upload', async () => {
      await nextTick();
      busy = document.querySelector('.el-loading-text')?.textContent ?? '';
      number++;
      return ok(stored(String(number)));
    });
    const { screen, model, files } = await openWith(undefined);
    expect(screen.text()).toContain(`请上传大小不超过 5MB，格式为 ${types} 的${name}`);

    await screen.chooseFile(file(good));
    expect(model.value).toBe('1');
    await screen.chooseFile(file(other, 5 * MB));

    expect(model.value).toBe('1,2');
    expect(files()).toEqual([shown('1'), shown('2')]);
    expect(busy).toBe(`正在上传${name}，请稍候...`);
    await loadingClosed();
    const [request] = uploads();
    expect(request.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect((request.body as FormData).get('file')).toMatchObject({ name: good });
    // 表单值变为刚上传的编号时不需要再查询
    expect(backend.calls('GET /resource/oss/listByIds/:ids')).toEqual([]);
  });

  it('一次选择多个', async () => {
    let number = 0;
    backend.on('POST /resource/oss/upload', () => ok(stored(String(++number))));
    const { screen, model } = await openWith('');

    await screen.chooseFile(file(good), file(other));

    expect(model.value).toBe('1,2');
  });

  it('全部上传结束后才关闭提示', async () => {
    const finish: (() => void)[] = [];
    backend.on('POST /resource/oss/upload', () => new Promise((resolve) => finish.push(() => resolve(ok(stored(String(finish.length)))))));
    const { screen } = await openWith('');
    void screen.chooseFile(file(good), file(other));
    await vi.waitFor(() => expect(finish).toHaveLength(2));
    const busy = () => document.querySelector('.el-loading-mask:not(.el-loading-fade-leave-active)') !== null;

    finish[0]();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(busy()).toBe(true);

    finish[1]();
    await settle();
    expect(busy()).toBe(false);
  });

  it('上传中清空表单后关闭提示，不再写入', async () => {
    let finish = (_: unknown) => {};
    backend.on('POST /resource/oss/upload', () => new Promise((resolve) => (finish = resolve)));
    backend.on('GET /resource/oss/listByIds/:ids', ok([stored('1')]));
    const { screen, model, files } = await openWith('1');
    void screen.chooseFile(file(good));
    await vi.waitFor(() => expect(document.querySelector('.el-loading-text')).not.toBeNull());

    model.value = '';
    await nextTick();
    finish(ok(stored('2')));
    await settle();

    expect([model.value, files()]).toEqual(['', []]);
  });

  it.each([
    [bad, 10, `文件格式不正确，请上传 ${types} ${format}`],
    ['README', 10, `文件格式不正确，请上传 ${types} ${format}`],
    [`a,b.${good.split('.')[1]}`, 10, '文件名不能包含英文逗号'],
    [good, 5 * MB + 1, `上传${name}大小不能超过 5MB`]
  ])('不能上传 %s（%i 字节）', async (fileName, size, message) => {
    const { screen, files, model } = await openWith('');

    await screen.chooseFile(file(fileName, size));

    expect(messages()).toEqual([message]);
    expect(uploads()).toEqual([]);
    expect([files(), model.value]).toEqual([[], '']);
  });

  it('可以设置类型、大小和提示；大小为 0 时不限制', async () => {
    backend.on('POST /resource/oss/upload', ok(stored('1')));
    const { screen, model } = await openWith('', { fileType: ['.ZIP', ''], fileSize: 0, showTip: false });
    expect(screen.text()).not.toContain('请上传大小不超过');
    expect(document.querySelector<HTMLInputElement>('input[type="file"]')!.accept).toBe('.zip');

    await screen.chooseFile(file('a.zip', 500 * MB));

    expect(model.value).toBe('1');
  });

  it('达到数量上限后不显示选择按钮，超出时提示', async () => {
    backend.on('GET /resource/oss/listByIds/:ids', ok([stored('1')]));
    const { screen } = await openWith('1', { limit: 1 });
    const picker = () => screen.text().includes(`选${component === FileUpload ? '取文件' : '择图片'}`);
    expect(picker()).toBe(false);

    await screen.chooseFile(file(good));

    expect(messages().at(-1)).toBe(`最多上传 1 ${unit}`);
    expect(uploads()).toEqual([]);
  });

  it.each([
    ['后端拒绝', fail('文件类型不允许'), '文件类型不允许'],
    ['应答中没有编号', ok({}), `上传${name}响应格式错误`],
    ['没有说明原因', { code: 500 }, `上传${name}响应格式错误`],
    ['网络中断', offline, `上传${name}失败`]
  ])('%s时说明原因，已有的保持不变', async (_case, reply, message) => {
    backend.on('GET /resource/oss/listByIds/:ids', ok([stored('1')])).on('POST /resource/oss/upload', reply);
    const { screen, model, files } = await openWith('1');

    await screen.chooseFile(file(good));

    expect(messages()).toEqual([message]);
    expect([model.value, files()]).toEqual(['1', [shown('1')]]);
    await loadingClosed();
  });

  describe('已有内容', () => {
    it('按编号显示，没有原始名称时用存储名称', async () => {
      backend.on('GET /resource/oss/listByIds/:ids', ok([stored('1'), { ...stored('2'), originalName: '' }]));

      const { files } = await openWith(' 1, 2 ,');

      expect(backend.last('GET /resource/oss/listByIds/:ids').params.ids).toBe('1,2');
      expect(files()).toEqual([shown('1'), component === FileUpload ? '2027/2.txt' : 'https://oss/2.txt']);
    });

    it('表单内容改变时重新读取，晚到的旧结果不再显示；清空时移除', async () => {
      let finish = (_: unknown) => {};
      backend
        .on('GET /resource/oss/listByIds/1', () => new Promise((resolve) => (finish = resolve)))
        .on('GET /resource/oss/listByIds/2', ok([stored('2')]));
      const { model, files } = await openWith('1');

      model.value = '2';
      await nextTick();
      finish(ok([stored('1')]));
      await settle();
      expect(files()).toEqual([shown('2')]);

      model.value = '';
      await settle();
      expect(files()).toEqual([]);
    });

    it('读取完成前不能上传，避免丢失已有内容', async () => {
      let finish = (_: unknown) => {};
      backend.on('GET /resource/oss/listByIds/:ids', () => new Promise((resolve) => (finish = resolve)));
      const opened = openWith('1');
      const input = await vi.waitFor(() => {
        const found = document.querySelector<HTMLInputElement>('input[type="file"]');
        expect(found).not.toBeNull();
        return found!;
      });
      expect(input.closest('.el-upload')!.classList.contains('is-disabled')).toBe(true);

      finish(ok([stored('1')]));
      await opened;
      await settle();

      expect(input.closest('.el-upload')!.classList.contains('is-disabled')).toBe(false);
    });

    it('读取期间清空表单后可以立即上传', async () => {
      backend.on('GET /resource/oss/listByIds/:ids', () => new Promise(() => {}));
      const { screen, model } = await openWith('1');
      const upload = () => screen.find('.el-upload')!.classList;
      expect(upload()).toContain('is-disabled');

      model.value = '';
      await settle();

      expect(upload()).not.toContain('is-disabled');
    });

    it('读取失败时只提示一次，继续上传不会丢失原有的编号', async () => {
      backend.on('GET /resource/oss/listByIds/:ids', fail('读取失败')).on('POST /resource/oss/upload', ok(stored('3')));
      const { screen, model } = await openWith('1,2');
      expect(messages()).toEqual(['读取失败']);

      await screen.chooseFile(file(good));

      expect(model.value).toBe('1,2,3');
    });

    it('读取失败前内容已改变时，不影响新的内容', async () => {
      let finish = (_: unknown) => {};
      backend
        .on('GET /resource/oss/listByIds/1', () => new Promise((resolve) => (finish = resolve)))
        .on('GET /resource/oss/listByIds/2', ok([stored('2')]));
      const { model, files } = await openWith('1');
      model.value = '2';
      await nextTick();

      finish(fail('读取失败'));
      await settle();

      expect(files()).toEqual([shown('2')]);
    });

    it('删除时同时删除存储的文件；删除失败时保留', async () => {
      backend.on('GET /resource/oss/listByIds/:ids', ok([stored('1'), stored('2')])).on('DELETE /resource/oss/:id');
      const { model, files, remove } = await openWith('1,2');

      await remove(0);
      expect(backend.last('DELETE /resource/oss/:id').params.id).toBe('1');
      expect([model.value, files()]).toEqual(['2', [shown('2')]]);

      backend.on('DELETE /resource/oss/:id', fail('文件正在使用'));
      await remove(0);
      expect(messages()).toEqual(['文件正在使用']);
      expect([model.value, files()]).toEqual(['2', [shown('2')]]);
    });

    it('禁用时只显示内容，不能选择和删除', async () => {
      backend.on('GET /resource/oss/listByIds/:ids', ok([stored('1')]));

      const { screen, files } = await openWith('1', { disabled: true });

      expect(files()).toEqual([shown('1')]);
      expect(screen.text()).not.toMatch(/选取文件|选择图片|请上传大小/);
      expect(document.querySelector('.el-icon--close, .el-upload-list__item-delete')).toBeNull();
    });
  });
});

it.each([
  ['photo', 'image/jpeg', ['jpg']],
  ['icon', 'image/svg+xml', ['svg']],
  ['photo', 'image/png', ['png']]
])('文件名 %s 没有扩展名时，按图片类型 %s 判断', async (fileName, type, fileType) => {
  backend.on('POST /resource/oss/upload', ok(stored('1'))).guardedBy(['system:oss:upload']);
  const screen = await open(ImageUpload, { props: { fileType } });

  await screen.chooseFile(file(fileName, 10, type));

  expect(backend.calls('POST /resource/oss/upload')).toHaveLength(1);
});
