import ConfigPage from '@/views/system/config/index.vue';
import { open } from '../../support/app';
import { backend, fail, offline, ok } from '../../support/backend';
import { downloads } from '../../support/browser';
import { expectLimits } from '../../support/form';
import { confirm, confirmation, dismiss, Field, messages, Screen } from '../../support/screen';

const item = (configId: number, configName: string, configKey: string, valueType: string, configValue: string | null, more = {}) => ({
  configId,
  configName,
  configKey,
  valueType,
  configValue,
  configType: 'Y',
  defaultValue: null as string | null,
  groupKey: 'account',
  displayOrder: configId,
  options: null as unknown,
  uiProps: {},
  editable: true,
  editableReason: null as string | null,
  remark: null as string | null,
  ...more
});
const register = item(1, '是否开启注册', 'sys.account.registerUser', 'switch', 'false', { defaultValue: 'true', remark: '关闭后不能注册' });
const password = item(2, '初始密码', 'sys.user.initPassword', 'password', 'Abc@12345678901', { defaultValue: '123456' });
const themes = [
  { label: '深色主题', value: 'theme-dark' },
  { label: '浅色主题', value: 'theme-light' }
];
const theme = item(3, '侧边栏主题', 'sys.index.sideTheme', 'select', 'theme-dark', {
  groupKey: 'theme',
  options: themes,
  defaultValue: 'theme-light'
});
const title = item(4, '页面标题', 'biz.title', 'text', '标题', {
  groupKey: 'advanced',
  configType: 'N',
  defaultValue: '',
  uiProps: { placeholder: '请输入' },
  remark: '显示在浏览器标签'
});
const locked = item(5, '只读文本', 'biz.locked', 'text', '', {
  groupKey: 'advanced',
  configType: 'N',
  defaultValue: 'x',
  editable: false,
  editableReason: '该配置已标记为只读'
});
const amount = item(6, '数量', 'biz.amount', 'number', '3', {
  groupKey: 'advanced',
  editable: false,
  editableReason: '该类型暂不支持在配置中心直接编辑'
});
const secret = item(7, '空密码', 'biz.secret', 'password', '', { groupKey: 'advanced', defaultValue: '' });

const panel = (...items: ReturnType<typeof item>[]) => ({
  groups: [
    ['account', '账号与登录'],
    ['theme', '界面与主题'],
    ['resource', '资源与文件'],
    ['advanced', '高级配置']
  ].map(([groupKey, groupName]) => ({ groupKey, groupName, items: items.filter((each) => each.groupKey === groupKey) }))
});
const everything = [register, password, theme, title, locked, amount, secret];

describe('参数设置', () => {
  beforeEach(() => backend.on('GET /system/config/panel', ok(panel(...everything))));

  const openPage = async (options = {}) => {
    const screen = await open(ConfigPage, options);
    backend.forget();
    return screen;
  };
  const cards = () => [...document.querySelectorAll('.config-setting-row')];
  const names = () => cards().map((card) => card.querySelector('strong')!.textContent);
  const element = (name: string) => cards().find((card) => card.querySelector('strong')!.textContent === name)!;
  const card = (name: string) => new Screen(() => element(name));
  const input = (name: string) => new Field(element(name).querySelector('.config-card-control')!);
  const reloads = () => backend.calls('GET /system/config/panel').length;

  describe('浏览', () => {
    it('按分组列出配置，每页 5 项', async () => {
      const screen = await openPage();
      const sections = () => [...document.querySelectorAll('.config-section-title')].map((section) => section.textContent);

      expect(names()).toEqual(['是否开启注册', '初始密码', '侧边栏主题', '页面标题', '只读文本']);
      expect(sections()).toEqual(['账号与登录2 项配置', '界面与主题1 项配置', '高级配置2 项配置']);

      const scroll = vi.spyOn(window, 'scrollTo');
      await screen.goToPage(2);
      expect(names()).toEqual(['数量', '空密码']);
      expect(scroll).toHaveBeenCalledWith({ top: 0 });

      await screen.pageSize(10);
      expect(names()).toHaveLength(7);
    });

    it('加载期间不提示没有匹配的配置项', async () => {
      let waiting = '';
      backend.on('GET /system/config/panel', async () => {
        await vi.waitFor(() => expect(document.body.textContent).toContain('全部配置'));
        waiting = document.body.textContent;
        return ok(panel());
      });

      const screen = await open(ConfigPage);

      expect(waiting).toContain('全部配置');
      expect(waiting).not.toContain('没有匹配的配置项');
      expect(screen.text()).toContain('没有匹配的配置项');
    });

    it('只看一个分组，从第一页开始', async () => {
      const screen = await openPage();
      await screen.goToPage(2);

      await screen.click('高级配置 (4)');
      expect(names()).toEqual(['页面标题', '只读文本', '数量', '空密码']);

      await screen.click('资源与文件 (0)');
      expect(names()).toEqual([]);
      expect(screen.text()).toContain('没有匹配的配置项');
      expect(screen.find('.el-pagination')).toBeUndefined();

      await screen.click('全部配置');
      expect(names()).toHaveLength(5);
    });

    it('在小屏幕上用下拉框选择分组', async () => {
      await openPage();
      const groups = new Field(document.querySelector('.config-mobile-group')!);
      expect(await groups.options()).toEqual(['全部配置', '账号与登录', '界面与主题', '资源与文件', '高级配置']);

      await groups.fill('界面与主题');

      expect(names()).toEqual(['侧边栏主题']);
    });

    it('显示类型、来源、说明、当前值和默认值，密码不显示明文', async () => {
      const screen = await openPage();
      await screen.pageSize(10);
      const shown = (name: string) =>
        ['.config-card-heading .el-tag', '.config-card-desc', '.config-card-warning', 'code', '.config-card-footer > span'].map((selector) =>
          [...element(name).querySelectorAll(selector)].map((part) => part.textContent!.trim()).join('、')
        );

      expect(shown('是否开启注册')).toEqual(['系统内置、switch', '关闭后不能注册', '', '', '默认值：true']);
      expect(shown('初始密码')).toEqual(['系统内置、password', '', '', '••••••••••••', '默认值：••••••']);
      expect(shown('页面标题')).toEqual(['用户自定义、text', '显示在浏览器标签', '', '标题', '默认值：空字符串']);
      expect(shown('只读文本')).toEqual(['用户自定义、text', '', '该配置已标记为只读', '未设置', '默认值：x']);
      expect(shown('空密码')).toEqual(['系统内置、password', '', '', '未设置', '默认值：未设置']);
      expect(shown('数量')).toEqual(['系统内置、number', '', '该类型暂不支持在配置中心直接编辑', '', '默认值：无默认值']);
      expect(element('数量').textContent).toContain('number 类型暂不支持面板编辑');
      expect(element('页面标题').textContent).toContain('biz.title');
    });

    it('加载失败时只提示一次，不会一直显示加载中', async () => {
      backend.on('GET /system/config/panel', fail('没有权限，请联系管理员授权', 403));

      const screen = await open(ConfigPage);

      expect(messages()).toEqual(['当前操作没有权限']);
      await screen.loaded();
    });

    it('应答格式错误时明确提示，而不是显示成没有配置', async () => {
      backend.on('GET /system/config/panel', ok({}));

      const screen = await open(ConfigPage);

      expect(messages()).toEqual(['配置面板响应 data.groups 必须是数组']);
      await screen.loaded();
    });
  });

  describe('权限', () => {
    it.each([
      ['system:config:remove', ['刷新缓存'], []],
      ['system:config:export', ['导出'], []],
      ['system:config:edit', [], ['编辑', '恢复默认']],
      ['system:config:list', [], []]
    ])('只有 %s 权限的普通用户不能管理配置定义', async (permission, toolbar, operations) => {
      const screen = await openPage({ permissions: ['system:config:list', permission], roles: ['common'] });

      expect(['刷新缓存', '导出', '管理配置定义'].filter((name) => screen.has(name))).toEqual(toolbar);
      expect(card('页面标题').buttons()).toEqual(operations);
      const disabled = operations.length === 0;
      expect([input('是否开启注册').disabled, input('侧边栏主题').disabled]).toEqual([disabled, disabled]);
    });

    it('超级管理员可以管理配置定义，内置参数不能删除', async () => {
      const screen = await openPage();

      expect(screen.has('管理配置定义')).toBe(true);
      expect(card('页面标题').buttons()).toEqual(['编辑', '定义', '删除', '恢复默认']);
      expect(card('页面标题').isDisabled('删除')).toBe(false);
      expect(card('初始密码').isDisabled('删除')).toBe(true);
    });

    it('不可编辑的配置不能修改，也不能恢复默认', async () => {
      backend.on('GET /system/config/panel', ok(panel(...everything.slice(0, 5).map((each) => ({ ...each, editable: false })))));

      await openPage();

      for (const name of names()) expect(card(name!).isDisabled('恢复默认')).toBe(true);
      expect(card('初始密码').isDisabled('编辑')).toBe(true);
      expect([input('是否开启注册').disabled, input('侧边栏主题').disabled]).toEqual([true, true]);
    });
  });

  describe('修改值', () => {
    beforeEach(() => backend.guardedBy(['system:config:edit']));

    /** 保存后，后端返回新的面板。 */
    const save = (...items: ReturnType<typeof item>[]) => {
      const progress = { disabled: false };
      backend.on('PUT /system/config/updateByKey', async () => {
        await nextTick();
        progress.disabled = Boolean(document.querySelector('.config-card-control .is-disabled, .config-card-control .is-loading'));
        backend.on('GET /system/config/panel', ok(panel(...items)));
        return ok();
      });
      return progress;
    };
    const saved = () => backend.last('PUT /system/config/updateByKey').body;

    it('切换开关立即保存，保存期间不能重复操作', async () => {
      const progress = save({ ...register, configValue: 'true' });
      await openPage();
      expect(input('是否开启注册').value()).toBe(false);

      await input('是否开启注册').fill(true);

      expect(saved()).toEqual({ configKey: 'sys.account.registerUser', configValue: true });
      expect(progress.disabled).toBe(true);
      expect(messages()).toEqual(['保存成功']);
      expect(input('是否开启注册').value()).toBe(true);
      expect(input('是否开启注册').disabled).toBe(false);
    });

    it('选择下拉项立即保存', async () => {
      const progress = save({ ...theme, configValue: 'theme-light' });
      await openPage();
      expect(input('侧边栏主题').value()).toBe('深色主题');
      expect(await input('侧边栏主题').options()).toEqual(['深色主题', '浅色主题']);

      await input('侧边栏主题').fill('浅色主题');

      expect(saved()).toEqual({ configKey: 'sys.index.sideTheme', configValue: 'theme-light' });
      expect(progress.disabled).toBe(true);
      expect(input('侧边栏主题').value()).toBe('浅色主题');
    });

    it.each(['保存', '回车'])('编辑文本后按%s保存', async (way) => {
      const progress = save({ ...title, configValue: '新标题' });
      await openPage();
      await card('页面标题').click('编辑');
      expect(input('页面标题').value()).toBe('标题');

      await input('页面标题').fill('新标题');
      expect(backend.calls()).toEqual([]);
      await (way === '保存' ? card('页面标题').click('保存') : input('页面标题').enter());

      expect(saved()).toEqual({ configKey: 'biz.title', configValue: '新标题' });
      expect(progress.disabled).toBe(true);
      expect(card('页面标题').buttons()).toContain('编辑');
      expect(element('页面标题').querySelector('code')!.textContent).toBe('新标题');
    });

    it('编辑密码时输入内容不可见；没有值的从空白开始', async () => {
      const screen = await openPage();
      await screen.pageSize(10);

      await card('初始密码').click('编辑');
      await card('页面标题').click('编辑');
      await card('空密码').click('编辑');

      expect(element('初始密码').querySelector('input')!.type).toBe('password');
      expect(input('初始密码').value()).toBe('Abc@12345678901');
      expect(element('页面标题').querySelector('input')!.type).toBe('text');
      expect(input('空密码').value()).toBe('');
    });

    it('取消编辑后保持原值', async () => {
      await openPage();
      await card('页面标题').click('编辑');
      await input('页面标题').fill('新标题');

      await card('页面标题').click('取消');
      expect(element('页面标题').querySelector('code')!.textContent).toBe('标题');
      await card('页面标题').click('编辑');

      expect(input('页面标题').value()).toBe('标题');
      expect(backend.calls()).toEqual([]);
    });

    it('保存失败时保持原值，已输入的文本不丢失', async () => {
      backend.on('PUT /system/config/updateByKey', fail('参数键值不能为空'));
      await openPage();

      await input('是否开启注册').fill(true);
      expect(input('是否开启注册').value()).toBe(false);
      await input('侧边栏主题').fill('浅色主题');
      expect(input('侧边栏主题').value()).toBe('深色主题');
      await card('页面标题').click('编辑');
      await input('页面标题').fill('新标题');
      await card('页面标题').click('保存');
      expect(input('页面标题').value()).toBe('新标题');
      expect(card('页面标题').isDisabled('保存')).toBe(false);

      expect(messages()).toEqual(['参数键值不能为空', '参数键值不能为空', '参数键值不能为空']);
      expect(reloads()).toBe(0);
    });
  });

  describe('恢复默认', () => {
    beforeEach(() => backend.guardedBy(['system:config:edit']));

    it('由后端恢复后重新加载', async () => {
      await openPage();
      backend.on('POST /system/config/resetByKey', () => {
        backend.on('GET /system/config/panel', ok(panel({ ...theme, configValue: 'theme-light' })));
        return ok('theme-light');
      });

      await card('侧边栏主题').click('恢复默认');

      expect(backend.last('POST /system/config/resetByKey').body).toEqual({ configKey: 'sys.index.sideTheme' });
      expect(messages()).toEqual(['已恢复默认']);
      expect(input('侧边栏主题').value()).toBe('浅色主题');
    });

    it('没有默认值时不可用，空字符串也是默认值', async () => {
      backend.on(
        'GET /system/config/panel',
        ok(panel(theme, { ...register, defaultValue: null }, { ...password, defaultValue: undefined as never }, title))
      );

      await openPage();

      expect(['是否开启注册', '初始密码', '侧边栏主题', '页面标题'].map((name) => card(name).isDisabled('恢复默认'))).toEqual([
        true,
        true,
        false,
        false
      ]);
    });

    it('失败时保持原值', async () => {
      backend.on('POST /system/config/resetByKey', fail('账号敏感配置仅超级管理员可编辑'));
      await openPage();

      await card('侧边栏主题').click('恢复默认');

      expect(messages()).toEqual(['账号敏感配置仅超级管理员可编辑']);
      expect(input('侧边栏主题').value()).toBe('深色主题');
      expect(card('侧边栏主题').isDisabled('恢复默认')).toBe(false);
    });
  });

  describe('管理配置定义', () => {
    // 只有超级管理员能看到，拥有全部权限
    beforeEach(() => backend.guardedBy(['system:config:add', 'system:config:edit', 'system:config:remove']));

    const openDrawer = async () => {
      const screen = await openPage();
      await screen.click('管理配置定义');
      return { screen, drawer: screen.dialog() };
    };
    const labels = ['参数名称', '参数键名', '参数类型', '当前值', '默认值', '分组', '显示顺序', 'UI 属性 JSON', '系统内置', '备注'];
    const blank = {
      参数名称: '',
      参数键名: '',
      参数类型: '文本',
      当前值: '',
      默认值: '',
      分组: '高级配置',
      显示顺序: '0',
      'UI 属性 JSON': '',
      系统内置: '否',
      备注: ''
    };

    it('新增后刷新列表，并清空表单', async () => {
      let saving: boolean | undefined;
      const { drawer } = await openDrawer();
      backend.on('POST /system/config', async () => {
        await nextTick();
        saving = Boolean(drawer.find('.el-button.is-loading'));
        return ok();
      });
      expect(drawer.title).toBe('配置定义管理');
      expect(drawer.values(...labels)).toEqual(blank);
      expect(await drawer.field('分组').options()).toEqual(['账号与登录', '界面与主题', '资源与文件', '高级配置']);

      await drawer.fill({
        参数名称: '客服电话',
        参数键名: 'biz.phone',
        当前值: '400',
        默认值: '100',
        分组: '资源与文件',
        显示顺序: 9,
        'UI 属性 JSON': '{"placeholder":"电话"}',
        系统内置: '是',
        备注: '说明'
      });
      await drawer.click('保存定义');

      expect(backend.last('POST /system/config').body).toEqual({
        configName: '客服电话',
        configKey: 'biz.phone',
        configValue: '400',
        valueType: 'text',
        defaultValue: '100',
        groupKey: 'resource',
        displayOrder: 9,
        optionsJson: null,
        uiPropsJson: '{"placeholder":"电话"}',
        configType: 'Y',
        remark: '说明'
      });
      expect(saving).toBe(true);
      expect(messages()).toEqual(['配置定义已保存']);
      expect(reloads()).toBe(1);
      expect(drawer.values(...labels)).toEqual(blank);
      expect(await drawer.errors()).toEqual({});
    });

    it('开关类型只能选择开启或关闭', async () => {
      backend.on('POST /system/config');
      const { drawer } = await openDrawer();
      await drawer.fill({ 参数名称: '开关', 参数键名: 'biz.switch', 参数类型: '开关' });
      expect(await drawer.field('当前值').options()).toEqual(['开启 true', '关闭 false']);
      expect(await drawer.field('默认值').options()).toEqual(['开启 true', '关闭 false']);

      await drawer.fill({ 当前值: '开启 true', 默认值: '关闭 false' });
      await drawer.click('保存定义');

      expect(backend.last('POST /system/config').body).toMatchObject({ valueType: 'switch', configValue: 'true', defaultValue: 'false' });
    });

    it('下拉选择类型需要填写选项，密码类型输入时不可见', async () => {
      backend.on('POST /system/config');
      const { drawer } = await openDrawer();
      expect(await drawer.field('参数类型').options()).toEqual(['开关', '下拉选择', '文本', '密码']);
      const type = () => document.querySelectorAll<HTMLInputElement>('.el-drawer .el-form-item')[3].querySelector('input')!.type;
      expect([drawer.hasField('选项 JSON'), type()]).toEqual([false, 'text']);

      await drawer.fill({ 参数类型: '密码' });
      expect(type()).toBe('password');

      await drawer.fill({
        参数名称: '颜色',
        参数键名: 'biz.color',
        参数类型: '下拉选择',
        当前值: 'red',
        '选项 JSON': '[{"label":"红","value":"red"}]'
      });
      await drawer.click('保存定义');
      expect(backend.last('POST /system/config').body).toMatchObject({ valueType: 'select', optionsJson: '[{"label":"红","value":"red"}]' });
    });

    it('必填项为空或超过长度时提示，不提交', async () => {
      const { drawer } = await openDrawer();
      await drawer.click('保存定义');
      expect(await drawer.errors()).toEqual({ 参数名称: '参数名称不能为空', 参数键名: '参数键名不能为空', 当前值: '参数键值不能为空' });
      expect(backend.calls()).toEqual([]);

      await expectLimits(drawer, {
        参数名称: [100, '参数名称长度不能超过100个字符'],
        参数键名: [100, '参数键名长度不能超过100个字符'],
        当前值: [500, '参数键值长度不能超过500个字符'],
        备注: [500, '备注长度不能超过500个字符']
      });
    });

    it('修改已有定义', async () => {
      backend.on('PUT /system/config');
      const screen = await openPage();
      await card('页面标题').click('定义');
      const drawer = screen.dialog();
      expect(drawer.values(...labels)).toEqual({
        参数名称: '页面标题',
        参数键名: 'biz.title',
        参数类型: '文本',
        当前值: '标题',
        默认值: '',
        分组: '高级配置',
        显示顺序: '4',
        'UI 属性 JSON': '{"placeholder":"请输入"}',
        系统内置: '否',
        备注: '显示在浏览器标签'
      });

      await drawer.fill({ 参数名称: '浏览器标题' });
      await drawer.click('保存定义');

      expect(backend.last('PUT /system/config').body).toEqual({
        configId: 4,
        configName: '浏览器标题',
        configKey: 'biz.title',
        configValue: '标题',
        valueType: 'text',
        defaultValue: '',
        groupKey: 'advanced',
        displayOrder: 4,
        optionsJson: null,
        uiPropsJson: '{"placeholder":"请输入"}',
        configType: 'N',
        remark: '显示在浏览器标签'
      });
      // 再次保存是新增，不能留下刚才的内容
      expect(drawer.values(...labels)).toEqual(blank);
    });

    it('修改下拉类型时带出选项；没有的属性显示为空', async () => {
      const screen = await openPage();

      await card('侧边栏主题').click('定义');

      expect(screen.dialog().field('选项 JSON').value()).toBe(JSON.stringify(themes));
      expect(screen.dialog().values('UI 属性 JSON', '备注')).toEqual({ 'UI 属性 JSON': '', 备注: '' });
    });

    it('修改时清空表单，变为新增', async () => {
      const screen = await openPage();
      await card('页面标题').click('定义');

      await screen.dialog().click('清空表单');

      expect(screen.dialog().values(...labels)).toEqual(blank);
    });

    it('关闭修改后再新增，新增表单是空白的', async () => {
      const screen = await openPage();
      await card('页面标题').click('定义');
      await screen.dialog().close();

      await screen.click('管理配置定义');

      expect(screen.dialog().values(...labels)).toEqual(blank);
    });

    it('后端拒绝时保留已填写的内容，可以再次提交', async () => {
      backend.on('POST /system/config', fail("新增参数'电话'失败，参数键名已存在"));
      const { drawer } = await openDrawer();
      await drawer.fill({ 参数名称: '电话', 参数键名: 'biz.title', 当前值: '400' });

      await drawer.click('保存定义');

      expect(messages()).toEqual(["新增参数'电话'失败，参数键名已存在"]);
      expect(drawer.values('参数名称', '当前值')).toEqual({ 参数名称: '电话', 当前值: '400' });
      expect(drawer.find('.el-button.is-loading')).toBeUndefined();
    });

    it('调整分组和显示顺序', async () => {
      let saving: boolean | undefined;
      const { drawer } = await openDrawer();
      backend.on('PUT /system/config/reorder', async () => {
        await nextTick();
        saving = Boolean(drawer.find('.el-button.is-loading'));
        return ok();
      });
      await drawer.tab('显示顺序');
      expect(drawer.rows().map((row) => row.cell('配置项'))).toEqual(everything.map((each) => each.configName));

      await drawer.rows()[0].field('显示顺序').fill(8);
      await drawer.rows()[2].field('分组').fill('高级配置');
      await drawer.click('保存显示顺序');

      expect(backend.last('PUT /system/config/reorder').body).toEqual(
        everything.map(({ configId, groupKey, displayOrder }) => ({
          configId,
          groupKey: configId === 3 ? 'advanced' : groupKey,
          displayOrder: configId === 1 ? 8 : displayOrder
        }))
      );
      expect(saving).toBe(true);
      expect(messages()).toEqual(['显示顺序已保存']);
      expect(reloads()).toBe(1);
    });

    it('调整顺序失败后可以再次保存', async () => {
      backend.on('PUT /system/config/reorder', fail('配置排序更新失败'));
      const { drawer } = await openDrawer();
      await drawer.tab('显示顺序');

      await drawer.click('保存显示顺序');

      expect(messages()).toEqual(['配置排序更新失败']);
      expect(drawer.find('.el-button.is-loading')).toBeUndefined();
    });

    it('确认后删除自定义参数，取消时不删除', async () => {
      await openPage();
      backend.on('DELETE /system/config/:id', () => {
        backend.on('GET /system/config/panel', ok(panel(register)));
        return ok();
      });

      await card('页面标题').click('删除');
      expect(confirmation()).toBe('是否确认删除参数键名为"biz.title"的配置定义？');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      await card('页面标题').click('删除');
      await confirm();
      expect(backend.last('DELETE /system/config/:id').params.id).toBe('4');
      expect(messages()).toEqual(['删除成功']);
      expect(names()).toEqual(['是否开启注册']);
    });
  });

  it('当前页在删除后不存在时，回到最后一页', async () => {
    const screen = await openPage();
    await screen.goToPage(2);
    backend.on('POST /system/config/resetByKey').guardedBy(['system:config:edit']);
    backend.on('GET /system/config/panel', ok(panel(register, password)));

    await card('空密码').click('恢复默认');

    expect(names()).toEqual(['是否开启注册', '初始密码']);
  });

  it('刷新缓存和导出', async () => {
    backend.on('DELETE /system/config/refreshCache').on('POST /system/config/export', () => new Blob(['参数']));
    const screen = await openPage();

    await screen.click('刷新缓存');
    expect(backend.calls('DELETE /system/config/refreshCache')).toHaveLength(1);
    expect(messages()).toEqual(['刷新缓存成功']);

    await screen.click('导出');
    expect(downloads).toEqual([{ name: expect.stringMatching(/^config_\d+\.xlsx$/), blob: expect.any(Blob) }]);
  });

  it('网络中断后可以重新进入页面', async () => {
    backend.on('GET /system/config/panel', offline);

    const screen = await open(ConfigPage);

    await screen.loaded();
    expect(screen.text()).toContain('没有匹配的配置项');
  });
});
