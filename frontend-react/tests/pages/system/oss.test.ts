import OssPage from '@/pages/system/oss';
import { closeApp, currentPath, open } from '../../support/app';
import { backend, fail, ok, page, withHeaders } from '../../support/backend';
import { downloads } from '../../support/browser';
import { appears, expectListRecovers, expectPageKept, expectSelectionCleared, itShowsOnlyPermitted } from '../../support/form';
import { confirm, confirmation, dismiss, messages, type Screen } from '../../support/screen';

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
  const images = () => [...document.querySelectorAll<HTMLImageElement>('.ant-table-row img')].map((image) => image.src);

  it('列出文件，按创建时间排列', async () => {
    const screen = await open(OssPage);

    expect(screen.rows().map((row) => row.values())).toEqual([
      {
        文件名: '2027/01/01/a1.png',
        原名: '照片.png',
        文件后缀: '.png',
        文件展示: '',
        创建时间: '2027-01-01 08:30:00',
        上传人: 'admin',
        服务商: 'minio'
      },
      {
        文件名: '2027/01/02/b2.pdf',
        原名: '报告.pdf',
        文件后缀: '.pdf',
        文件展示: 'https://cdn.example.com/b2.pdf',
        创建时间: '2027-01-02 09:00:00',
        上传人: 'admin',
        服务商: 'minio'
      }
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10', ...sorted });
  });

  itShowsOnlyPermitted(OssPage, 'system:oss:list', {
    'system:oss:upload': { toolbar: ['上传文件', '上传图片'], calls: ['POST /resource/oss/upload'] },
    'system:oss:remove': { toolbar: ['删除'], row: ['删除'], calls: ['DELETE /resource/oss/11'] },
    'system:oss:download': { row: ['下载'], calls: ['GET /resource/oss/download/11'] },
    'system:config:edit': { toolbar: ['预览开关:禁用'], calls: ['PUT /system/config/updateByKey'] },
    'system:ossConfig:list': { toolbar: ['配置管理'], calls: ['GET /resource/oss/config/list'] }
  });

  it('打开存储配置', async () => {
    const screen = await openPage();

    await screen.click('配置管理');

    expect(currentPath()).toBe('/system/oss-config/index');
  });

  describe('列表中的图片预览', () => {
    it('图片显示缩略图，其他文件显示地址', async () => {
      const file = (fileSuffix: string, ossId: number) => ({ ...photo, ossId, fileSuffix, url: `https://cdn.example.com/x${fileSuffix}` });
      backend.on('GET /resource/oss/list', page(['.png', '.jpg', '.JPEG', '.gif', '.webp', '.svg', '.txt'].map(file)));

      const screen = await open(OssPage);

      expect(images()).toEqual(['.png', '.jpg', '.JPEG', '.gif', '.webp'].map((suffix) => `https://cdn.example.com/x${suffix}`));
      expect(screen.rows().map((row) => row.cell('文件展示'))).toEqual([
        ...Array(5).fill(''),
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

      expect(backend.last('PUT /system/config/updateByKey').body).toEqual({ configKey: 'sys.oss.previewListResource', configValue: value });
      expect(messages()).toEqual([`${action}成功`]);
      expect(screen.has(after)).toBe(true);
      expect(images()).toHaveLength(shown);
      expect(screen.rows()[0].cell('文件展示')).toBe(shown ? '' : photo.url);
    });

    it('没有设置过时默认预览；后端拒绝修改时保持原样', async () => {
      backend.on(PREVIEW, ok()).on('PUT /system/config/updateByKey', fail('操作失败'));
      const screen = await openPage();
      expect(images()).toHaveLength(1);

      await screen.click('预览开关 : 禁用');

      expect(messages()).toEqual(['操作失败']);
      expect(screen.isDisabled('预览开关 : 禁用')).toBe(false);
      expect(images()).toHaveLength(1);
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
      // 输入时不查询
      expect(backend.calls()).toEqual([]);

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

    it('没有数据时显示共 0 条，查询失败后可以继续操作', async () => {
      backend.on('GET /resource/oss/list', page([]));
      const screen = await open(OssPage);
      expect(screen.text()).toContain('共 0 条');

      await expectListRecovers(screen, 'GET /resource/oss/list');
    });

    it('翻页后不再保留原来的选择', async () => {
      await expectSelectionCleared(await openPage(), '删除');
    });

    it.each<[string, (screen: Screen) => Promise<unknown>]>([
      ['点击搜索', (screen) => screen.click('搜索')],
      ['在“文件名”中按回车', (screen) => screen.field('文件名').enter()],
      ['在“原名”中按回车', (screen) => screen.field('原名').enter()],
      ['在“文件后缀”中按回车', (screen) => screen.field('文件后缀').enter()],
      ['在“服务商”中按回车', (screen) => screen.field('服务商').enter()]
    ])('刷新停在当前页，%s后回到第一页', async (_way, search) => {
      await expectPageKept(await openPage(), 'GET /resource/oss/list', search);
    });
  });

  it('点击表头在降序和升序之间切换，从第一页开始；翻页时保持，重置后恢复', async () => {
    const screen = await openPage();
    await screen.goToPage(2);
    const marked = () =>
      [...document.querySelectorAll('.ant-table-thead th[aria-sort]')].map((header) => [header.textContent, header.getAttribute('aria-sort')]);
    expect(marked()).toEqual([['创建时间', 'ascending']]);

    const orders: unknown[] = [];
    for (const header of ['创建时间', '创建时间', '创建时间', '服务商', '服务商', '服务商']) {
      await screen.sortBy(header);
      const { pageNum, orderByColumn, isAsc } = query();
      orders.push([pageNum, orderByColumn, isAsc]);
      expect(marked()).toEqual([[header, isAsc]]);
    }
    expect(orders).toEqual([
      ['1', 'createTime', 'descending'],
      ['1', 'createTime', 'ascending'],
      ['1', 'createTime', 'descending'],
      ['1', 'service', 'descending'],
      ['1', 'service', 'ascending'],
      ['1', 'service', 'descending']
    ]);

    await screen.goToPage(2);
    expect(query()).toMatchObject({ pageNum: '2', orderByColumn: 'service', isAsc: 'descending' });

    await screen.click('重置');
    expect(query()).toMatchObject(sorted);
    expect(marked()).toEqual([['创建时间', 'ascending']]);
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
        shown = [await appears(() => messages().includes(waiting)), await appears(() => dialog.find('.ant-btn-loading'))];
        return ok({ ossId: '13', url: 'https://cdn.example.com/c3', fileName: name });
      });
      expect(dialog.title).toBe(kind);
      expect(dialog.text()).toContain(tip);

      await dialog.chooseFile(new File(['内容'], name));
      expect(backend.calls()).toEqual([]);
      if (kind === '上传文件') expect(dialog.text()).toContain(name);
      else expect(dialog.find('.ant-upload-list-item img')!.getAttribute('src')).toMatch(/^blob:/);
      await dialog.click('确定');

      expect((backend.last('POST /resource/oss/upload').body as FormData).get('file')).toMatchObject({ name });
      expect(shown).toEqual([true, true]);
      expect(messages()).toEqual(['上传成功']);
      expect(screen.hasDialog()).toBe(false);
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

      await dialog.press('.ant-upload-list-item-action');
      expect(dialog.text()).not.toContain('一.pdf');
      await dialog.chooseFile(new File(['x'], '二.pdf'));
      expect(dialog.text()).toContain('二.pdf');
    });

    it('移除、更换图片和离开页面后释放缩略图', async () => {
      const revoke = vi.spyOn(URL, 'revokeObjectURL');
      const { dialog } = await openUpload('上传图片');
      await dialog.chooseFile(new File(['x'], '一.png'));
      const first = dialog.find('.ant-upload-list-item img')!.getAttribute('src');

      await dialog.press('.ant-upload-list-item-action button, button.ant-upload-list-item-action');
      expect(revoke.mock.calls).toEqual([[first]]);

      await dialog.chooseFile(new File(['x'], '二.png'));
      const second = dialog.find('.ant-upload-list-item img')!.getAttribute('src');
      await closeApp();
      expect(revoke.mock.calls).toEqual([[first], [second]]);
    });

    it('上传失败时只提示一次原因，保留已选择的文件', async () => {
      backend.on('POST /resource/oss/upload', fail('上传文件不能为空'));
      const { dialog } = await openUpload();
      await dialog.chooseFile(new File([''], '空.txt'));

      await dialog.click('确定');

      expect(messages()).toEqual(['上传文件不能为空']);
      expect(dialog.text()).toContain('空.txt');
      expect(dialog.find('.ant-btn-loading')).toBeUndefined();
    });

    it('取消后再次打开时没有上次选择的文件', async () => {
      const { screen, dialog } = await openUpload();
      await dialog.chooseFile(new File(['x'], '一.pdf'));

      await dialog.click('取消');
      expect(screen.hasDialog()).toBe(false);
      await screen.click('上传图片');

      expect(screen.dialog().find('.ant-upload-list-item')).toBeUndefined();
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
      expect(confirmation()).toBe('是否确认删除OSS对象存储编号为 "12" 的数据项？');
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
