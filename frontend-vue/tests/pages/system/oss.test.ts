import OssPage from '@/views/system/oss/index.vue';
import { currentPath, open } from '../../support/app';
import { backend, fail, offline, ok, page, withHeaders } from '../../support/backend';
import { downloads } from '../../support/browser';
import { actions } from '../../support/form';
import { confirm, confirmation, dismiss, messages } from '../../support/screen';

const photo = {
  ossId: 11,
  fileName: '2027/01/01/a1.png',
  originalName: '照片.png',
  fileSuffix: '.png',
  url: 'https://cdn.example.com/a1.png',
  createTime: '2027-01-01 08:30:00',
  createByName: 'admin',
  service: 'minio'
};
const report = {
  ...photo,
  ossId: 12,
  fileName: '2027/01/02/b2.pdf',
  originalName: '报告.pdf',
  fileSuffix: '.pdf',
  url: 'https://cdn.example.com/b2.pdf',
  createTime: '2027-01-02 09:00:00'
};
const PREVIEW = 'GET /system/config/configKey/sys.oss.previewListResource';

describe('文件管理', () => {
  beforeEach(() => backend.on('GET /resource/oss/list', page([photo, report], 25)).on(PREVIEW, ok('true')));

  const openPage = async () => {
    const screen = await open(OssPage);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /resource/oss/list').query;
  const sorted = { orderByColumn: 'createTime', isAsc: 'ascending' };
  const images = () => [...document.querySelectorAll<HTMLImageElement>('.el-table__row img')].map((image) => image.src);

  it('列出文件，按创建时间排列', async () => {
    const screen = await open(OssPage);

    expect(screen.rows().map((row) => row.values())).toEqual([
      { 文件名: '2027/01/01/a1.png', 原名: '照片.png', 文件后缀: '.png', 文件展示: '', 创建时间: '2027-01-01', 上传人: 'admin', 服务商: 'minio' },
      {
        文件名: '2027/01/02/b2.pdf',
        原名: '报告.pdf',
        文件后缀: '.pdf',
        文件展示: 'https://cdn.example.com/b2.pdf',
        创建时间: '2027-01-02',
        上传人: 'admin',
        服务商: 'minio'
      }
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10', ...sorted });
  });

  it.each([
    ['system:oss:upload', ['上传文件', '上传图片'], []],
    ['system:oss:remove', ['删除'], ['删除']],
    ['system:oss:download', [], ['下载']],
    ['system:config:edit', ['预览开关:禁用'], []],
    ['system:ossConfig:list', ['配置管理'], []],
    ['system:oss:list', [], []]
  ])('只有 %s 权限时只显示对应操作', async (permission, toolbar, row) => {
    const screen = await open(OssPage, { permissions: ['system:oss:list', permission], roles: ['common'] });

    expect(actions(screen)).toEqual({ toolbar, row });
  });

  it('打开存储配置', async () => {
    const screen = await openPage();

    await screen.click('配置管理');

    expect(currentPath()).toBe('/system/oss-config/index');
  });

  describe('列表中的图片预览', () => {
    it('图片显示缩略图，其他文件显示地址', async () => {
      const file = (fileSuffix: string) => ({ ...photo, fileSuffix, url: `https://cdn.example.com/x${fileSuffix}` });
      backend.on('GET /resource/oss/list', page(['.png', '.jpg', '.JPEG', '.gif', '.svg', '.txt'].map(file)));

      const screen = await open(OssPage);

      expect(images()).toEqual(['https://cdn.example.com/x.png', 'https://cdn.example.com/x.jpg', 'https://cdn.example.com/x.JPEG']);
      expect(screen.rows().map((row) => row.cell('文件展示'))).toEqual([
        '',
        '',
        '',
        'https://cdn.example.com/x.gif',
        'https://cdn.example.com/x.svg',
        'https://cdn.example.com/x.txt'
      ]);
    });

    it.each([
      ['停用', 'true', '预览开关 : 禁用', '预览开关 : 启用', false, 0],
      ['启用', 'false', '预览开关 : 启用', '预览开关 : 禁用', true, 1]
    ])('%s预览', async (action, current, button, after, value, shown) => {
      backend.on(PREVIEW, ok(current));
      const screen = await openPage();
      expect(images()).toHaveLength(1 - shown);
      backend.on('PUT /system/config/updateByKey', () => {
        backend.on(PREVIEW, ok(String(value)));
        return ok();
      });

      await screen.click(button);
      expect(confirmation()).toBe(`确认要"${action}""预览列表图片"配置吗?`);
      await confirm();

      expect(backend.last('PUT /system/config/updateByKey').body).toEqual({ configKey: 'sys.oss.previewListResource', configValue: value });
      expect(messages()).toEqual([`${action}成功`]);
      expect(screen.has(after)).toBe(true);
      expect(images()).toHaveLength(shown);
      expect(screen.rows()[0].cell('文件展示')).toBe(shown ? '' : photo.url);
    });

    it('取消确认或后端拒绝时保持原样', async () => {
      backend.on('PUT /system/config/updateByKey', fail('操作失败'));
      const screen = await openPage();
      await screen.click('预览开关 : 禁用');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      await screen.click('预览开关 : 禁用');
      await confirm();

      expect(messages()).toEqual(['操作失败']);
      expect(screen.has('预览开关 : 禁用')).toBe(true);
    });
  });

  describe('查询', () => {
    it('按全部条件查询，从第一页开始；重置后恢复', async () => {
      const screen = await openPage();
      await screen.goToPage(2);
      expect(query()).toEqual({ pageNum: '2', pageSize: '10', ...sorted });

      await screen.fill({ 文件名: 'a1', 原名: '照片', 文件后缀: '.png', 创建时间: ['2027-01-01', '2027-01-31'], 服务商: 'minio' });
      await screen.click('搜索');
      expect(query()).toEqual({
        pageNum: '1',
        pageSize: '10',
        fileName: 'a1',
        originalName: '照片',
        fileSuffix: '.png',
        service: 'minio',
        'params[beginCreateTime]': '2027-01-01 00:00:00',
        'params[endCreateTime]': '2027-01-31 23:59:59',
        ...sorted
      });

      await screen.goToPage(2);
      await screen.click('重置');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', ...sorted });
      expect(screen.values('文件名', '创建时间', '服务商')).toEqual({ 文件名: '', 创建时间: ['', ''], 服务商: '' });
      expect(screen.rows()).toHaveLength(2);
    });

    it.each(['文件名', '原名', '文件后缀', '服务商'])('在“%s”中按回车开始查询', async (label) => {
      const screen = await openPage();
      await screen.fill({ [label]: 'x' });

      await screen.field(label).enter();

      expect(Object.values(query())).toContain('x');
    });

    it('修改每页条数，隐藏查询条件后刷新', async () => {
      const screen = await openPage();

      await screen.pageSize(20);
      expect(query()).toMatchObject({ pageNum: '1', pageSize: '20' });

      await screen.click('隐藏搜索');
      expect(screen.has('搜索')).toBe(false);
      await screen.click('刷新');
      expect(backend.calls('GET /resource/oss/list')).toHaveLength(2);
    });

    it('没有数据时不显示分页', async () => {
      backend.on('GET /resource/oss/list', page([]));

      const screen = await open(OssPage);

      expect(screen.find('.el-pagination')).toBeUndefined();
    });

    it.each(['刷新', '重置'])('%s失败后表格仍在，可以继续操作', async (button) => {
      const screen = await openPage();
      backend.on('GET /resource/oss/list', offline);

      await screen.click(button);

      await screen.loaded();
      expect(screen.headers()).toContain('文件名');
    });
  });

  it('点击表头依次按降序、升序排列和取消排序，多列同时生效', async () => {
    const screen = await openPage();
    const orders: unknown[] = [];
    for (const header of ['创建时间', '服务商', '创建时间', '服务商', '创建时间', '服务商', '服务商']) {
      await screen.sortBy(header);
      const { orderByColumn, isAsc } = query();
      orders.push([header, orderByColumn, isAsc]);
    }

    expect(orders).toEqual([
      ['创建时间', 'createTime', 'descending'],
      ['服务商', 'createTime,service', 'descending,descending'],
      ['创建时间', 'createTime,service', 'ascending,descending'],
      ['服务商', 'createTime,service', 'ascending,ascending'],
      ['创建时间', 'service', 'ascending'],
      ['服务商', undefined, undefined],
      ['服务商', 'service', 'descending']
    ]);

    backend.forget();
    await screen.sortBy('文件名');
    expect(backend.calls()).toEqual([]);

    await screen.click('重置');
    expect(query()).toMatchObject(sorted);
    await screen.sortBy('服务商');
    expect(query()).toMatchObject({ orderByColumn: 'createTime,service', isAsc: 'ascending,descending' });
  });

  it('点击排序箭头直接选择方向，再点一次取消', async () => {
    const screen = await openPage();

    await screen.press('.sort-caret.ascending');
    expect(query()).toMatchObject({ orderByColumn: 'createTime', isAsc: 'ascending' });
    await screen.press('.sort-caret.descending');
    expect(query()).toMatchObject({ orderByColumn: 'createTime', isAsc: 'descending' });
    await screen.press('.sort-caret.descending');
    expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
  });

  it('表头标出当前的排序方向，重置后清除', async () => {
    const screen = await openPage();
    const marked = () =>
      [...document.querySelectorAll('.el-table__header th')]
        .map((header) => header.className.match(/\b(ascending|descending)\b/)?.[0])
        .filter(Boolean);

    await screen.sortBy('创建时间');
    await screen.sortBy('服务商');
    await screen.sortBy('服务商');
    expect(marked()).toEqual(['descending', 'ascending']);

    await screen.click('重置');
    expect(marked()).toEqual([]);
  });

  describe('上传', () => {
    const openUpload = async (kind = '上传文件') => {
      const screen = await openPage();
      await screen.click(kind);
      return { screen, dialog: screen.dialog() };
    };
    const sized = (name: string, size: number, type = '') => Object.defineProperty(new File(['x'], name, { type }), 'size', { value: size });
    const LIMIT = 5 * 1024 * 1024;

    it.each([
      ['上传文件', '报告.pdf', '请上传大小不超过 5MB，格式为 doc/docx/xls/xlsx/ppt/pptx/txt/pdf 的文件', '正在上传文件，请稍候...'],
      ['上传图片', '照片.JPG', '请上传大小不超过 5MB，格式为 png/jpg/jpeg 的图片', '正在上传图片，请稍候...']
    ])('%s：选择后点确定才上传，成功后刷新列表', async (kind, name, tip, waiting) => {
      const { screen, dialog } = await openUpload(kind);
      let shown: unknown[] = [];
      backend.on('POST /resource/oss/upload', async () => {
        await nextTick();
        shown = [document.querySelector('.el-loading-text')?.textContent, Boolean(dialog.find('.el-button.is-loading'))];
        return ok({ ossId: '13', url: 'https://cdn.example.com/c3', fileName: name });
      });
      expect(dialog.title).toBe(kind);
      expect(dialog.text()).toContain(tip);

      await dialog.chooseFile(new File(['内容'], name));
      expect(backend.calls()).toEqual([]);
      if (kind === '上传文件') expect(dialog.text()).toContain(name);
      await dialog.click('确定');

      expect((backend.last('POST /resource/oss/upload').body as FormData).get('file')).toMatchObject({ name });
      expect(shown).toEqual([waiting, true]);
      expect(messages()).toEqual(['上传成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(screen.find('.el-loading-text')).toBeUndefined();
      expect(backend.calls('GET /resource/oss/list')).toHaveLength(1);
    });

    it.each([
      ['上传文件', '病毒.exe', '文件格式不正确，请上传 doc/docx/xls/xlsx/ppt/pptx/txt/pdf 格式文件'],
      ['上传文件', '没有后缀', '文件格式不正确，请上传 doc/docx/xls/xlsx/ppt/pptx/txt/pdf 格式文件'],
      ['上传文件', '照片.png', '文件格式不正确，请上传 doc/docx/xls/xlsx/ppt/pptx/txt/pdf 格式文件'],
      ['上传图片', '报告.pdf', '文件格式不正确，请上传 png/jpg/jpeg 图片格式文件'],
      ['上传文件', '报告,1.pdf', '文件名不能包含英文逗号']
    ])('%s时不接受“%s”', async (kind, name, message) => {
      const { dialog } = await openUpload(kind);

      await dialog.chooseFile(new File(['x'], name, { type: name.endsWith('.png') ? 'image/png' : '' }));

      expect(messages()).toEqual([message]);
      await dialog.click('确定');
      expect(messages().at(-1)).toBe('请选择要上传的文件');
      expect(backend.calls()).toEqual([]);
    });

    it.each([
      ['上传文件', '报告.pdf', '上传文件大小不能超过 5MB'],
      ['上传图片', '照片.png', '上传图片大小不能超过 5MB']
    ])('%s：恰好 5MB 可以，超过时提示', async (kind, name, message) => {
      const { dialog } = await openUpload(kind);

      await dialog.chooseFile(sized(name, LIMIT + 1));
      expect(messages()).toEqual([message]);

      backend.on('POST /resource/oss/upload', ok({}));
      await dialog.chooseFile(sized(name, LIMIT));
      await dialog.click('确定');
      expect(messages()).toEqual([message, '上传成功']);
    });

    it.each(['image/png', 'image/jpeg'])('没有后缀但类型为 %s 的文件可以作为图片上传', async (type) => {
      backend.on('POST /resource/oss/upload', ok({}));
      const { dialog } = await openUpload('上传图片');

      await dialog.chooseFile(new File(['x'], '截图', { type }));
      await dialog.click('确定');

      expect(messages()).toEqual(['上传成功']);
    });

    it('一次只能选择一个文件，移除后可以重新选择', async () => {
      const { dialog } = await openUpload();
      await dialog.chooseFile(new File(['x'], '一.pdf'));
      expect(dialog.has('选取文件')).toBe(false);

      await dialog.chooseFile(new File(['x'], '二.pdf'));
      expect(messages()).toEqual(['最多上传 1 个文件']);
      expect(dialog.text()).not.toContain('二.pdf');

      await dialog.press('.el-icon--close');
      expect(dialog.text()).not.toContain('一.pdf');
      await dialog.chooseFile(new File(['x'], '二.pdf'));
      expect(dialog.text()).toContain('二.pdf');
    });

    it('上传失败时只提示一次原因，保留已选择的文件', async () => {
      backend.on('POST /resource/oss/upload', fail('上传文件不能为空'));
      const { dialog } = await openUpload();
      await dialog.chooseFile(new File([''], '空.txt'));

      await dialog.click('确定');

      expect(messages()).toEqual(['上传文件不能为空']);
      expect(dialog.text()).toContain('空.txt');
      expect(dialog.find('.el-button.is-loading')).toBeUndefined();
      expect(document.querySelector('.el-loading-text')).toBeNull();
    });

    it('取消后再次打开时没有上次选择的文件', async () => {
      const { screen, dialog } = await openUpload();
      await dialog.chooseFile(new File(['x'], '一.pdf'));

      await dialog.click('取消');
      expect(screen.hasDialog()).toBe(false);
      await screen.click('上传图片');

      expect(screen.dialog().find('.el-upload-list__item')).toBeUndefined();
      expect(backend.calls()).toEqual([]);
    });
  });

  it('下载文件，使用原来的文件名', async () => {
    backend.on('GET /resource/oss/download/:id', withHeaders(new Blob(['内容']), { 'download-filename': encodeURIComponent('报告.pdf') }));
    const screen = await openPage();

    await screen.row('报告.pdf').click('下载');

    expect(backend.last('GET /resource/oss/download/:id').params.id).toBe('12');
    expect(downloads).toEqual([{ name: '报告.pdf', blob: expect.any(Blob) }]);
  });

  describe('删除', () => {
    beforeEach(() => backend.on('DELETE /resource/oss/:ids'));

    it('确认后删除并刷新列表，取消时不删除', async () => {
      const screen = await openPage();
      await screen.row('报告.pdf').click('删除');
      expect(confirmation()).toBe('是否确认删除OSS对象存储编号为"12"的数据项?');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      await screen.row('报告.pdf').click('删除');
      await confirm();

      expect(backend.calls()[0]).toMatchObject({ method: 'DELETE', path: '/resource/oss/12' });
      expect(backend.calls('GET /resource/oss/list')).toHaveLength(1);
      expect(messages()).toEqual(['删除成功']);
    });

    it('删除选中的多个文件，后端拒绝时显示原因', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('删除')).toBe(true);
      for (const row of screen.rows()) await row.select();
      await screen.click('删除');
      await confirm();
      expect(backend.last('DELETE /resource/oss/:ids').params.ids).toBe('11,12');

      backend.on('DELETE /resource/oss/:ids', fail('删除文件失败'));
      await screen.row('照片.png').click('删除');
      await confirm();
      expect(messages().at(-1)).toBe('删除文件失败');
    });
  });
});
