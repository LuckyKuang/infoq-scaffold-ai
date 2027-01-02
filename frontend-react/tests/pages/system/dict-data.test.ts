import DictDataPage from '@/pages/system/dict/data';
import { currentPath, open, readDictionary } from '../../support/app';
import { backend, fail, ok, page } from '../../support/backend';
import { downloads } from '../../support/browser';
import {
  expectErrorsCleared,
  expectLimits,
  expectListRecovers,
  expectPageKept,
  expectSavesOnce,
  expectSelectionCleared,
  itShowsOnlyPermitted
} from '../../support/form';
import { confirm, confirmation, dismiss, messages, type Screen } from '../../support/screen';

const male = {
  dictCode: 1,
  dictType: 'sys_user_sex',
  dictLabel: '男',
  dictValue: '0',
  cssClass: '',
  listClass: 'default',
  dictSort: 1,
  remark: '性别男',
  createTime: '2027-01-01 08:30:00'
};
const female = { ...male, dictCode: 2, dictLabel: '女', dictValue: '1', listClass: 'danger', dictSort: 2, remark: '' };
const types = [
  { dictId: 1, dictName: '用户性别', dictType: 'sys_user_sex' },
  { dictId: 6, dictName: '系统是否', dictType: 'sys_yes_no' }
];

const route = { route: '/system/dict-data/index/:dictId', at: '/system/dict-data/index/1' };

describe('字典数据', () => {
  beforeEach(() => {
    backend.on('GET /system/dict/type/optionselect', ok(types)).on('GET /system/dict/data/list', page([male, female], 25));
  });

  const openDict = () => open(DictDataPage, route);
  const openPage = async () => {
    const screen = await openDict();
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /system/dict/data/list').query;

  it('列出所选字典的数据', async () => {
    const screen = await openDict();

    expect(screen.rows().map((row) => row.values())).toEqual([
      { 字典标签: '男', 字典键值: '0', 字典排序: '1', 备注: '性别男', 创建时间: '2027-01-01 08:30:00' },
      { 字典标签: '女', 字典键值: '1', 字典排序: '2', 备注: '', 创建时间: '2027-01-01 08:30:00' }
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10', dictType: 'sys_user_sex' });
    expect(screen.field('字典名称').value()).toBe('用户性别');
  });

  it('标签按回显样式显示，没有样式的显示为普通文字', async () => {
    const styled = (dictLabel: string, listClass: string | null, cssClass: string | null) => ({
      ...male,
      dictCode: dictLabel,
      dictLabel,
      listClass,
      cssClass
    });
    backend.on(
      'GET /system/dict/data/list',
      page([
        styled('默认', 'default', ''),
        styled('未设置', null, null),
        styled('空白', '', null),
        styled('成功', 'success', ''),
        styled('主要', 'primary', ''),
        styled('自定义', null, 'my-tag'),
        styled('默认加自定义', 'default', 'my-tag')
      ])
    );

    await openDict();

    const tags = [...document.querySelectorAll('.ant-table-row .ant-tag')].map((tag) => [
      tag.textContent,
      tag.className.match(/ant-tag-(success|processing)|my-tag/g)
    ]);
    expect(tags).toEqual([
      ['成功', ['ant-tag-success']],
      ['主要', ['ant-tag-processing']],
      ['自定义', ['ant-tag-processing', 'my-tag']],
      ['默认加自定义', ['ant-tag-processing', 'my-tag']]
    ]);
  });

  itShowsOnlyPermitted(
    DictDataPage,
    'system:dict:list',
    {
      'system:dict:add': { toolbar: ['新增'], calls: ['POST /system/dict/data'] },
      'system:dict:edit': { toolbar: ['修改'], row: ['修改'], calls: ['PUT /system/dict/data'] },
      'system:dict:remove': { toolbar: ['删除'], row: ['删除'], calls: ['DELETE /system/dict/data/1'] },
      'system:dict:export': { toolbar: ['导出'], calls: ['POST /system/dict/data/export'] }
    },
    { ...route, always: ['关闭'] }
  );

  it('关闭后回到字典列表', async () => {
    const screen = await openPage();

    await screen.click('关闭');

    expect(currentPath()).toBe('/system/dict');
  });

  describe('查询', () => {
    it('可以改选其他字典，重置后回到最初的字典', async () => {
      const screen = await openPage();
      await screen.goToPage(2);
      expect(query()).toEqual({ pageNum: '2', pageSize: '10', dictType: 'sys_user_sex' });

      await screen.fill({ 字典名称: '系统是否', 字典标签: '是' });
      await screen.click('搜索');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', dictType: 'sys_yes_no', dictLabel: '是' });

      await screen.goToPage(2);
      await screen.click('重置');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', dictType: 'sys_user_sex' });
      expect(screen.values('字典名称', '字典标签')).toEqual({ 字典名称: '用户性别', 字典标签: '' });
    });

    it('在“字典标签”中按回车开始查询', async () => {
      const screen = await openPage();
      await screen.fill({ 字典标签: '男' });
      // 输入时不查询
      expect(backend.calls()).toEqual([]);

      await screen.field('字典标签').enter();

      expect(query()).toMatchObject({ dictLabel: '男' });
    });

    it('修改每页条数，隐藏查询条件后刷新', async () => {
      const screen = await openPage();

      await screen.pageSize(20);
      expect(query()).toMatchObject({ pageNum: '1', pageSize: '20' });

      await screen.click('隐藏搜索');
      expect(screen.has('搜索')).toBe(false);
      await screen.click('刷新');
      expect(backend.calls('GET /system/dict/data/list')).toHaveLength(2);
    });

    it('没有数据时显示共 0 条，查询失败后可以继续操作', async () => {
      backend.on('GET /system/dict/data/list', page([]));
      const screen = await openDict();
      expect(screen.text()).toContain('共 0 条');

      await expectListRecovers(screen, 'GET /system/dict/data/list');
    });

    it('翻页后不再保留原来的选择', async () => {
      await expectSelectionCleared(await openPage(), '删除');
    });

    it.each<[string, (screen: Screen) => Promise<unknown>]>([
      ['点击搜索', (screen) => screen.click('搜索')],
      ['在“字典标签”中按回车', (screen) => screen.field('字典标签').enter()]
    ])('刷新停在当前页，%s后回到第一页', async (_way, search) => {
      await expectPageKept(await openPage(), 'GET /system/dict/data/list', search);
    });

    it.each([
      ['字典已被删除', ok([]), '字典不存在'],
      ['读取字典失败', fail('系统繁忙'), '系统繁忙']
    ])('%s时提示，页面不会一直显示加载中', async (_case, reply, message) => {
      backend.on('GET /system/dict/type/optionselect', reply);

      const screen = await openDict();

      expect(messages()).toEqual([message]);
      expect(backend.calls('GET /system/dict/data/list')).toEqual([]);
      expect(screen.isLoading()).toBe(false);
    });
  });

  describe('新增', () => {
    const openForm = async () => {
      const screen = await openPage();
      await screen.click('新增');
      return { screen, form: screen.dialog() };
    };
    const blank = { 字典类型: 'sys_user_sex', 数据标签: '', 数据键值: '', 样式属性: '', 显示排序: '0', 回显样式: '主要(primary)', 备注: '' };
    const labels = Object.keys(blank);

    it('保存期间不能重复提交，网络中断后可以再次保存', async () => {
      const { form } = await openForm();
      await form.fill({ 数据标签: '未知', 数据键值: '2' });

      await expectSavesOnce(form, 'POST /system/dict/data');
    });

    it('填写后保存到当前字典，并让其他页面重新读取', async () => {
      backend.on('POST /system/dict/data');
      const { screen, form } = await openForm();
      await readDictionary('sys_user_sex');
      expect(form.title).toBe('新增字典数据');
      expect(form.values(...labels)).toEqual(blank);
      expect(form.field('字典类型').disabled).toBe(true);

      await form.fill({ 数据标签: '未知', 数据键值: '2', 样式属性: 'my-tag', 显示排序: 3, 回显样式: '信息(info)', 备注: '说明' });
      await form.click('确定');

      expect(backend.last('POST /system/dict/data').body).toEqual({
        dictType: 'sys_user_sex',
        dictLabel: '未知',
        dictValue: '2',
        cssClass: 'my-tag',
        dictSort: 3,
        listClass: 'info',
        remark: '说明'
      });
      expect(messages()).toEqual(['操作成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/dict/data/list')).toHaveLength(1);
      expect(await readDictionary('sys_user_sex')).toBe('重新读取');
    });

    it('可选的回显样式', async () => {
      const { form } = await openForm();

      expect(await form.field('回显样式').options()).toEqual([
        '默认(default)',
        '主要(primary)',
        '成功(success)',
        '信息(info)',
        '警告(warning)',
        '危险(danger)'
      ]);
    });

    it('必填项为空或超过长度时提示，不提交', async () => {
      const { form } = await openForm();
      await form.field('显示排序').fill('');
      await form.click('确定');
      expect(await form.errors()).toEqual({ 数据标签: '数据标签不能为空', 数据键值: '数据键值不能为空', 显示排序: '字典排序不能为空' });
      expect(backend.calls()).toEqual([]);

      await form.fill({ 显示排序: 1 });
      await expectLimits(form, {
        数据标签: [100, '数据标签长度不能超过100个字符'],
        数据键值: [100, '数据键值长度不能超过100个字符'],
        样式属性: [100, '样式属性长度不能超过100个字符'],
        备注: [500, '备注长度不能超过500个字符']
      });
    });

    it('后端拒绝时保留已填写的内容，也不影响其他页面的字典', async () => {
      backend.on('POST /system/dict/data', fail("新增字典数据'0'失败，字典键值已存在"));
      const { form } = await openForm();
      await readDictionary('sys_user_sex');
      await form.fill({ 数据标签: '男', 数据键值: '0' });

      await form.click('确定');

      expect(messages()).toEqual(["新增字典数据'0'失败，字典键值已存在"]);
      expect(form.values('数据标签', '数据键值')).toEqual({ 数据标签: '男', 数据键值: '0' });
      expect(await readDictionary('sys_user_sex')).toBe('使用缓存');
    });

    it.each(['取消', '关闭'])('%s修改后再新增，新增表单是空白的', async (way) => {
      backend.on('GET /system/dict/data/:id', ok(female));
      const screen = await openPage();
      await screen.row('女').click('修改');
      await (way === '取消' ? screen.dialog().click('取消') : screen.dialog().close());
      expect(screen.hasDialog()).toBe(false);

      await screen.click('新增');

      expect(screen.dialog().values(...labels)).toEqual(blank);
    });

    it('再次打开表单时不显示上次的校验提示', async () => {
      await expectErrorsCleared(await openPage());
    });
  });

  describe('修改', () => {
    beforeEach(() => backend.on('GET /system/dict/data/:id', (request) => ok(request.params.id === '1' ? male : female)).on('PUT /system/dict/data'));

    it('显示原有内容，保存修改后的内容', async () => {
      const screen = await openPage();
      await screen.row('男').click('修改');
      const form = screen.dialog();
      expect(form.title).toBe('修改字典数据');
      expect(form.values('字典类型', '数据标签', '数据键值', '样式属性', '显示排序', '回显样式', '备注')).toEqual({
        字典类型: 'sys_user_sex',
        数据标签: '男',
        数据键值: '0',
        样式属性: '',
        显示排序: '1',
        回显样式: '默认(default)',
        备注: '性别男'
      });

      await form.fill({ 数据标签: '男性' });
      await form.click('确定');

      const { createTime: _createTime, ...rest } = male;
      expect(backend.last('PUT /system/dict/data').body).toEqual({ ...rest, dictLabel: '男性' });
      expect(messages()).toEqual(['操作成功']);
    });

    it('改选了其他字典但尚未查询时，仍然刷新这条数据所属的字典', async () => {
      const screen = await openPage();
      await readDictionary('sys_user_sex');
      await readDictionary('sys_yes_no');
      await screen.fill({ 字典名称: '系统是否' });

      await screen.row('男').click('修改');
      await screen.dialog().click('确定');

      expect(await readDictionary('sys_user_sex')).toBe('重新读取');
      expect(await readDictionary('sys_yes_no')).toBe('使用缓存');
    });

    it('只有选中一行时才能用工具栏修改', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('女').select();
      await screen.row('男').select();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('男').select();

      await screen.click('修改');

      expect(screen.dialog().field('数据标签').value()).toBe('女');
    });
  });

  describe('删除', () => {
    beforeEach(() => backend.on('DELETE /system/dict/data/:ids'));

    it('确认后删除并刷新列表，取消时不删除', async () => {
      const screen = await openPage();
      await screen.row('女').click('删除');
      expect(confirmation()).toBe('是否确认删除字典编码为 "2" 的数据项？');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      await screen.row('女').click('删除');
      await confirm();

      expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /system/dict/data/2', 'GET /system/dict/data/list']);
      expect(messages()).toEqual(['删除成功']);
    });

    it('删除选中的多条数据，并让其他页面重新读取这个字典', async () => {
      const screen = await openPage();
      await readDictionary('sys_user_sex');
      await readDictionary('sys_yes_no');
      expect(screen.isDisabled('删除')).toBe(true);
      for (const row of screen.rows()) await row.select();
      await screen.fill({ 字典名称: '系统是否' });

      await screen.click('删除');
      await confirm();

      expect(backend.last('DELETE /system/dict/data/:ids').params.ids).toBe('1,2');
      expect(await readDictionary('sys_user_sex')).toBe('重新读取');
      expect(await readDictionary('sys_yes_no')).toBe('使用缓存');
    });
  });

  it('按当前条件导出', async () => {
    backend.on('POST /system/dict/data/export', () => new Blob(['数据']));
    const screen = await openPage();
    await screen.fill({ 字典标签: '男' });

    await screen.click('导出');

    expect(backend.last('POST /system/dict/data/export').body).toMatchObject({ dictType: 'sys_user_sex', dictLabel: '男' });
    expect(downloads).toEqual([{ name: expect.stringMatching(/^dict_data_\d+\.xlsx$/), blob: expect.any(Blob) }]);
  });
});
