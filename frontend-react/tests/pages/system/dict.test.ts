import DictPage from '@/pages/system/dict';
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

const sex = { dictId: 1, dictName: '用户性别', dictType: 'sys_user_sex', remark: '性别列表', createTime: '2027-01-01 08:30:00' };
const yesNo = { dictId: 6, dictName: '系统是否', dictType: 'sys_yes_no', remark: '', createTime: '2027-01-02 09:00:00' };

describe('字典管理', () => {
  beforeEach(() => backend.on('GET /system/dict/type/list', page([sex, yesNo], 25)));

  const openPage = async () => {
    const screen = await open(DictPage);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /system/dict/type/list').query;
  const blank = { 字典名称: '', 字典类型: '', 备注: '' };

  it('列出字典，点击字典类型查看其中的数据', async () => {
    const screen = await open(DictPage);

    expect(screen.rows().map((row) => row.values())).toEqual([
      { 字典名称: '用户性别', 字典类型: 'sys_user_sex', 备注: '性别列表', 创建时间: '2027-01-01 08:30:00' },
      { 字典名称: '系统是否', 字典类型: 'sys_yes_no', 备注: '', 创建时间: '2027-01-02 09:00:00' }
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10' });

    await screen.row('系统是否').click('sys_yes_no');
    expect(currentPath()).toBe('/system/dict-data/index/6');
  });

  itShowsOnlyPermitted(DictPage, 'system:dict:list', {
    'system:dict:list': { row: ['sys_user_sex'], calls: ['GET /system/dict/type/list'] },
    'system:dict:add': { toolbar: ['新增'], row: ['sys_user_sex'], calls: ['POST /system/dict/type'] },
    'system:dict:edit': { toolbar: ['修改'], row: ['sys_user_sex', '修改'], calls: ['PUT /system/dict/type'] },
    'system:dict:remove': {
      toolbar: ['删除', '刷新缓存'],
      row: ['sys_user_sex', '删除'],
      calls: ['DELETE /system/dict/type/1', 'DELETE /system/dict/type/refreshCache']
    },
    'system:dict:export': { toolbar: ['导出'], row: ['sys_user_sex'], calls: ['POST /system/dict/type/export'] }
  });

  describe('查询', () => {
    it('按全部条件查询，从第一页开始；重置后恢复', async () => {
      const screen = await openPage();
      await screen.goToPage(2);
      expect(query()).toEqual({ pageNum: '2', pageSize: '10' });

      await screen.fill({ 字典名称: '性别', 字典类型: 'sex', 创建时间: ['2027-01-01', '2027-01-31'] });
      await screen.click('搜索');
      expect(query()).toEqual({
        pageNum: '1',
        pageSize: '10',
        dictName: '性别',
        dictType: 'sex',
        'params[beginTime]': '2027-01-01 00:00:00',
        'params[endTime]': '2027-01-31 23:59:59'
      });

      await screen.goToPage(2);
      await screen.click('重置');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
      expect(screen.values('字典名称', '字典类型', '创建时间')).toEqual({ 字典名称: '', 字典类型: '', 创建时间: ['', ''] });
    });

    it.each(['字典名称', '字典类型'])('在“%s”中按回车开始查询', async (label) => {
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
      expect(query()).toEqual({ pageNum: '1', pageSize: '20' });

      await screen.click('隐藏搜索');
      expect(screen.has('搜索')).toBe(false);
      await screen.click('刷新');
      expect(backend.calls('GET /system/dict/type/list')).toHaveLength(2);
    });

    it('没有数据时显示共 0 条，查询失败后可以继续操作', async () => {
      backend.on('GET /system/dict/type/list', page([]));
      const screen = await open(DictPage);
      expect(screen.text()).toContain('共 0 条');

      await expectListRecovers(screen, 'GET /system/dict/type/list');
    });

    it('翻页后不再保留原来的选择', async () => {
      await expectSelectionCleared(await openPage(), '删除');
    });

    it.each<[string, (screen: Screen) => Promise<unknown>]>([
      ['点击搜索', (screen) => screen.click('搜索')],
      ['在“字典名称”中按回车', (screen) => screen.field('字典名称').enter()],
      ['在“字典类型”中按回车', (screen) => screen.field('字典类型').enter()]
    ])('刷新停在当前页，%s后回到第一页', async (_way, search) => {
      await expectPageKept(await openPage(), 'GET /system/dict/type/list', search);
    });
  });

  describe('新增', () => {
    const openForm = async () => {
      const screen = await openPage();
      await screen.click('新增');
      return { screen, form: screen.dialog() };
    };

    it('保存期间不能重复提交，网络中断后可以再次保存', async () => {
      const { form } = await openForm();
      await form.fill({ 字典名称: '优先级', 字典类型: 'biz_priority' });

      await expectSavesOnce(form, 'POST /system/dict/type');
    });

    it('填写后保存并刷新列表', async () => {
      backend.on('POST /system/dict/type');
      const { screen, form } = await openForm();
      await readDictionary('sys_user_sex');
      expect(form.title).toBe('新增字典类型');

      await form.fill({ 字典名称: '优先级', 字典类型: 'biz_priority', 备注: '说明' });
      await form.click('确定');

      expect(backend.last('POST /system/dict/type').body).toEqual({ dictName: '优先级', dictType: 'biz_priority', remark: '说明' });
      expect(messages()).toEqual(['操作成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /system/dict/type/list')).toHaveLength(1);
      expect(await readDictionary('sys_user_sex')).toBe('重新读取');
    });

    it('必填项为空或超过长度时提示，不提交', async () => {
      const { form } = await openForm();
      await form.click('确定');
      expect(await form.errors()).toEqual({ 字典名称: '字典名称不能为空', 字典类型: '字典类型不能为空' });
      expect(backend.calls()).toEqual([]);

      await expectLimits(form, {
        字典名称: [100, '字典名称长度不能超过100个字符'],
        字典类型: [100, '字典类型长度不能超过100个字符'],
        备注: [500, '备注长度不能超过500个字符']
      });
    });

    it('后端拒绝时保留已填写的内容', async () => {
      backend.on('POST /system/dict/type', fail("新增字典'优先级'失败，字典类型已存在"));
      const { form } = await openForm();
      await form.fill({ 字典名称: '优先级', 字典类型: 'sys_user_sex' });

      await form.click('确定');

      expect(messages()).toEqual(["新增字典'优先级'失败，字典类型已存在"]);
      expect(form.values('字典名称', '字典类型')).toEqual({ 字典名称: '优先级', 字典类型: 'sys_user_sex' });
    });

    it('取消后再次打开是空白表单', async () => {
      const { screen, form } = await openForm();
      await form.fill({ 字典名称: '优先级', 备注: '说明' });

      await form.click('取消');
      expect(screen.hasDialog()).toBe(false);
      await screen.click('新增');

      expect(screen.dialog().values('字典名称', '字典类型', '备注')).toEqual(blank);
      expect(backend.calls()).toEqual([]);
    });

    it('再次打开表单时不显示上次的校验提示', async () => {
      await expectErrorsCleared(await openPage());
    });
  });

  describe('修改', () => {
    beforeEach(() => backend.on('GET /system/dict/type/:id', (request) => ok(request.params.id === '1' ? sex : yesNo)).on('PUT /system/dict/type'));

    it('显示原有内容，保存修改后的内容', async () => {
      const screen = await openPage();
      await screen.row('用户性别').click('修改');
      const form = screen.dialog();
      expect(form.title).toBe('修改字典类型');
      expect(form.values('字典名称', '字典类型', '备注')).toEqual({ 字典名称: '用户性别', 字典类型: 'sys_user_sex', 备注: '性别列表' });

      await form.fill({ 字典名称: '性别' });
      await form.click('确定');

      expect(backend.last('PUT /system/dict/type').body).toEqual({ dictId: 1, dictName: '性别', dictType: 'sys_user_sex', remark: '性别列表' });
      expect(messages()).toEqual(['操作成功']);
    });

    it('关闭修改后再新增，新增表单是空白的', async () => {
      const screen = await openPage();
      await screen.row('用户性别').click('修改');
      await screen.dialog().close();

      await screen.click('新增');

      expect(screen.dialog().values('字典名称', '字典类型', '备注')).toEqual(blank);
    });

    it('只有选中一行时才能用工具栏修改', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('系统是否').select();
      await screen.row('用户性别').select();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('用户性别').select();

      await screen.click('修改');

      expect(screen.dialog().field('字典名称').value()).toBe('系统是否');
    });
  });

  describe('删除', () => {
    beforeEach(() => backend.on('DELETE /system/dict/type/:ids'));

    it('确认后删除并刷新列表，取消时不删除', async () => {
      const screen = await openPage();
      await readDictionary('sys_yes_no');
      backend.forget();
      await screen.row('系统是否').click('删除');
      expect(confirmation()).toBe('是否确认删除字典编号为 "6" 的数据项？');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      await screen.row('系统是否').click('删除');
      await confirm();

      expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /system/dict/type/6', 'GET /system/dict/type/list']);
      expect(messages()).toEqual(['删除成功']);
      expect(await readDictionary('sys_yes_no')).toBe('重新读取');
    });

    it('删除选中的多个字典，后端拒绝时显示原因', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('删除')).toBe(true);
      for (const row of screen.rows()) await row.select();
      await screen.click('删除');
      await confirm();
      expect(backend.last('DELETE /system/dict/type/:ids').params.ids).toBe('1,6');

      backend.on('DELETE /system/dict/type/:ids', fail('用户性别已分配,不能删除'));
      await screen.row('用户性别').click('删除');
      await confirm();
      expect(messages().at(-1)).toBe('用户性别已分配,不能删除');
    });
  });

  it('刷新缓存后，其他页面重新读取字典', async () => {
    backend.on('DELETE /system/dict/type/refreshCache');
    const screen = await openPage();
    await readDictionary('sys_user_sex');

    await screen.click('刷新缓存');

    expect(backend.calls('DELETE /system/dict/type/refreshCache')).toHaveLength(1);
    expect(messages()).toEqual(['刷新成功']);
    expect(await readDictionary('sys_user_sex')).toBe('重新读取');
  });

  it('按当前条件导出，包括创建时间', async () => {
    backend.on('POST /system/dict/type/export', () => new Blob(['字典']));
    const screen = await openPage();
    await screen.fill({ 字典名称: '性别', 创建时间: ['2027-01-01', '2027-01-31'] });

    await screen.click('导出');

    expect(backend.last('POST /system/dict/type/export').body).toMatchObject({
      dictName: '性别',
      'params[beginTime]': '2027-01-01 00:00:00',
      'params[endTime]': '2027-01-31 23:59:59'
    });
    expect(downloads).toEqual([{ name: expect.stringMatching(/^dict_\d+\.xlsx$/), blob: expect.any(Blob) }]);
  });
});
