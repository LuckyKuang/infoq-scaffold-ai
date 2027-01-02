import { readFileSync } from 'node:fs';
import type { ComponentType } from 'react';
import ForgotPasswordPage from '@/pages/forgot-password';
import LoginPage from '@/pages/login';
import JobPage from '@/pages/monitor/job/index';
import RegisterPage from '@/pages/register';
import ClientPage from '@/pages/system/client/index';
import ConfigPage from '@/pages/system/config/index';
import DeptPage from '@/pages/system/dept/index';
import DictDataPage from '@/pages/system/dict/data';
import DictPage from '@/pages/system/dict/index';
import InvitePage from '@/pages/system/invite/index';
import MenuPage from '@/pages/system/menu/index';
import NoticePage from '@/pages/system/notice/index';
import OssConfigPage from '@/pages/system/oss/config';
import PostPage from '@/pages/system/post/index';
import RolePage from '@/pages/system/role/index';
import UserPage from '@/pages/system/user/index';
import ProfilePage from '@/pages/system/user/profile/index';
import { open, type OpenOptions } from '../../support/app';
import { backend, ok, page } from '../../support/backend';
import { Field, fiberOf, type Screen, settle } from '../../support/screen';

/**
 * 后端的字段规则清单由后端的 FieldRuleTest 保证与实现一致。
 * 这里逐条检查：后端必然拒绝的内容，页面在提交前就会提示或不能输入。
 */
const rules = readFileSync('../backend/infoq-admin/src/test/resources/field-rules.txt', 'utf8')
  .split(/\r?\n/)
  .filter((line) => line && !line.startsWith('#'))
  .flatMap((line) => {
    const [endpoints, field, rule] = line.split(' | ');
    return endpoints.split(', ').map((endpoint) => ({ endpoint, field, rule }));
  });

interface Form {
  show: () => Promise<Screen>;
  /** 表单中没有，或由页面自动提交的字段。 */
  absent?: string[];
  /** 页面不检查、提交后由后端提示的规则。 */
  missing?: string[];
  /** 页面比后端更严格的规则。 */
  stricter?: string[];
}

const show = async (view: ComponentType, press = '新增', options: OpenOptions = {}) => {
  const screen = await open(view, options);
  await screen.click(press);
  return screen.dialog();
};
const visitor = (view: ComponentType, at: string) => () => open(view, { permissions: null, at });
const profile = () => open(ProfilePage, { at: '/user/profile' });

const forms: Record<string, Form> = {
  'POST /system/client': { show: () => show(ClientPage) },
  'POST /system/config': { show: () => show(ConfigPage, '管理配置定义') },
  'POST /system/dept': { show: () => show(DeptPage) },
  'POST /system/dict/type': { show: () => show(DictPage), missing: ['dictType reject 1abc,Abc,a-b,_a ~ a1_b'] },
  'POST /system/dict/data': {
    show: () => show(DictDataPage, '新增', { route: '/system/dict-data/index/:dictId', at: '/system/dict-data/index/1' }),
    // 当前字典，只读
    absent: ['dictType']
  },
  'POST /system/invite/generate': { show: () => show(InvitePage, '生成邀请码') },
  'PUT /system/invite/cancel': {
    async show() {
      const screen = await open(InvitePage);
      await screen.rows()[0].click('作废');
      return screen.dialog();
    },
    // 所选的邀请码
    absent: ['inviteId']
  },
  'POST /monitor/job': { show: () => show(JobPage) },
  'POST /system/menu': {
    async show() {
      const form = await show(MenuPage);
      // 隐藏菜单才需要填写说明
      await form.fill({ 菜单类型: '菜单', 显示状态: '隐藏' });
      return form;
    },
    missing: ['perms reject system,system:user ~ system:user:list']
  },
  'POST /system/notice': { show: () => show(NoticePage), absent: ['remark'], missing: ['noticeTitle reject <b>x</b> ~ 1 < 2'] },
  // 桶权限类型是单选，默认已选择
  'POST /resource/oss/config': { show: () => show(OssConfigPage), absent: ['ext1'] },
  'POST /system/post': { show: () => show(PostPage) },
  'POST /system/role': { show: () => show(RolePage) },
  'POST /system/user': {
    show: () => show(UserPage),
    absent: ['userType'],
    missing: ['userName reject <<b>b>x ~ tom', 'nickName reject <<b>b>x ~ 小明'],
    stricter: ['userName max 30']
  },
  'PUT /system/user/profile': { show: profile, missing: ['nickName reject <<b>b>x ~ 小明'] },
  'PUT /system/user/profile/updatePwd': {
    async show() {
      const screen = await profile();
      await screen.tab('修改密码');
      return screen;
    }
  },
  // 登录时只检查是否填写，长度不符时由后端说明
  'POST /auth/login#password': {
    show: visitor(LoginPage, '/login'),
    absent: ['clientId', 'grantType'],
    missing: ['username min 2', 'username max 30', 'password min 5', 'password max 30']
  },
  'POST /auth/register': { show: visitor(RegisterPage, '/register'), absent: ['clientId', 'grantType'], stricter: ['username max 30'] },
  'POST /auth/forgot-password': { show: visitor(ForgotPasswordPage, '/forgot-password') }
};

/** 表单中的各个字段，按提交给后端的名称。 */
const fieldsOf = (screen: Screen) => {
  const nameOf = (item: Element) => {
    let fiber = fiberOf(item);
    while (fiber && !('name' in (fiber.memoizedProps ?? {}))) fiber = fiber.return;
    return String((fiber?.memoizedProps as { name?: unknown })?.name);
  };
  return new Map(screen.findAll('.ant-form-item').map((item) => [nameOf(item), item]));
};
/** 恰好 length 个字、其他方面都正确的内容。 */
const sized = (field: string, length: number) => {
  if (field === 'email') return `${'a'.repeat(length - 5)}@b.cn`;
  if (/password$/i.test(field)) return 'Aa1@'.padEnd(length, 'a').slice(0, length);
  if (field === 'queryParam') return `{"a":"${'a'.repeat(length - 8)}"}`;
  return (/^phone/.test(field) ? '13800138000' : '').padEnd(length, 'a');
};

/**
 * 对照一条规则。missing：后端会拒绝而页面放过；stricter：后端接受而页面不允许。
 * 固定选项（单选、下拉）只可能没有选择，不可能填入规则以外的内容。
 */
const compare = async (name: string, item: Element, rule: string): Promise<'missing' | 'stricter' | undefined> => {
  const field = new Field(item);
  /** 页面是否允许提交这个内容；输入被截断或自动改正时，原内容无法提交。 */
  const allows = async (value: string) => {
    // 内容没有改变时不触发检查，先填写再清空
    if (!value) await field.fill('a');
    await field.fill(value);
    await field.leave();
    // 校验状态在 10 毫秒后才更新
    await new Promise((resolve) => setTimeout(resolve, 15));
    await settle();
    return field.value() === value && !item.matches('.ant-form-item-has-error');
  };
  const [kind, ...rest] = rule.split(' ');
  const limit = Number(rest[0]);
  if (item.querySelector('.ant-select, .ant-radio-wrapper, .ant-checkbox-wrapper, input[readonly]')) {
    return ['blank', 'missing'].includes(kind) && !String(field.value()) && !item.querySelector('.ant-form-item-required') ? 'missing' : undefined;
  }
  let invalid: string[];
  let valid: string[] = [];
  if (kind === 'max') [invalid, valid] = [[sized(name, limit + 1)], [sized(name, limit)]];
  else if (kind === 'min') [invalid, valid] = [[sized(name, limit - 1)], [sized(name, limit)]];
  else if (kind === 'atLeast') [invalid, valid] = [[String(limit - 1)], [String(limit)]];
  else if (kind === 'atMost') [invalid, valid] = [[String(limit + 1)], [String(limit)]];
  else if (kind === 'reject')
    [invalid, valid] = rest
      .join(' ')
      .split(' ~ ')
      .map((examples) => examples.split(','));
  else invalid = [''];
  for (const value of invalid) if (await allows(value)) return 'missing';
  for (const value of valid) if (!(await allows(value))) return 'stricter';
  return undefined;
};

/** 不通过以上表单填写的接口。 */
const elsewhere = [
  // 表格中的开关和按钮，只提交所在行的编号与新状态
  'PUT /system/client/changeStatus',
  'PUT /monitor/job/changeStatus',
  'PUT /resource/oss/config/changeStatus',
  'PUT /system/role/changeStatus',
  'PUT /system/role/authUser/cancel',
  'PUT /system/user/changeStatus',
  'POST /system/config/resetByKey',
  // 参数设置页的单项修改和排序
  'PUT /system/config/updateByKey',
  'PUT /system/config/reorder',
  // 角色的数据权限对话框，只有下拉框和树
  'PUT /system/role/dataScope',
  // 重置密码的输入框，规则在 system/user.test.ts 中逐条检查
  'PUT /system/user/resetPwd',
  // 注册和找回密码页面的发送按钮，使用同一个邮箱输入框
  'POST /auth/email/code',
  // 第三方登录返回后自动提交
  'POST /auth/oauth/ticket',
  // 本页面不提供的登录方式
  'POST /auth/login#email',
  'POST /auth/login#miniapp'
];

describe('页面在提交前检查后端的字段规则', () => {
  beforeEach(() => {
    backend
      .on('GET /.*', { code: 200, msg: '', data: [], rows: [], total: 0 })
      .on('GET /auth/code', ok({ captchaEnabled: false, registerEnabled: true, mailEnabled: true, forgotPasswordEnabled: true }))
      .on('GET /system/config/panel', ok({ groups: [] }))
      .on('GET /system/dict/type/optionselect', ok([{ dictId: 1, dictName: '用户性别', dictType: 'sys_user_sex' }]))
      .on('GET /system/invite/list', page([{ inviteId: 1, inviteCode: 'CODE', status: '0' }]))
      .on('GET /system/user/', ok({ posts: null, roles: [] }))
      .on('GET /system/user/profile', ok({ user: { userName: 'tom', nickName: '汤姆' }, roleGroup: '', postGroup: '' }));
  });

  it.each(Object.entries(forms))('%s', async (endpoint, { show, absent = [], missing = [], stricter = [] }) => {
    const fields = fieldsOf(await show());
    const found = { absent: new Set<string>(), missing: [] as string[], stricter: [] as string[] };
    // 固定选项的取值由字典决定
    for (const { field, rule } of rules.filter((each) => each.endpoint === endpoint && !each.rule.startsWith('only '))) {
      const item = fields.get(field);
      if (!item || new Field(item).disabled) found.absent.add(field);
      else {
        const difference = await compare(field, item, rule);
        if (difference) found[difference].push(`${field} ${rule}`);
      }
    }

    expect({ ...found, absent: [...found.absent] }).toEqual({ absent, missing, stricter });
  });

  it('清单中的其他接口不由表单填写', () => {
    const others = new Set(rules.map(({ endpoint }) => endpoint).filter((endpoint) => !(endpoint in forms)));
    // 修改与新增使用同一个表单
    const edits = [...others].filter((endpoint) => endpoint.startsWith('PUT ') && endpoint.replace('PUT', 'POST') in forms);

    expect([...others].filter((endpoint) => !edits.includes(endpoint)).sort()).toEqual([...elsewhere].sort());
  });
});
