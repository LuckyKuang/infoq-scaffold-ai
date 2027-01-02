import type { Component } from 'vue';
import LoginInfoPage from '@/views/monitor/loginInfo/index.vue';
import OperLogPage from '@/views/monitor/operLog/index.vue';
import DictPage from '@/views/system/dict/index.vue';
import InvitePage from '@/views/system/invite/index.vue';
import OssPage from '@/views/system/oss/index.vue';
import RolePage from '@/views/system/role/index.vue';
import UserPage from '@/views/system/user/index.vue';
import { open } from '../../support/app';
import { backend } from '../../support/backend';

/** 页面、日期条件的名称、列表接口、参数名称。 */
const pages: [string, Component, string, string, string?][] = [
  ['登录日志', LoginInfoPage, '登录时间', '/monitor/loginInfo/list'],
  ['操作日志', OperLogPage, '操作时间', '/monitor/operLog/list'],
  ['字典管理', DictPage, '创建时间', '/system/dict/type/list'],
  ['邀请码', InvitePage, '生成时间', '/system/invite/list'],
  ['文件管理', OssPage, '创建时间', '/resource/oss/list', 'CreateTime'],
  ['角色管理', RolePage, '创建时间', '/system/role/list'],
  ['用户管理', UserPage, '创建时间', '/system/user/list']
];

describe('按日期查询', () => {
  it.each(pages)('%s：手动输入日期时，同样包含结束当天', async (_title, view, label, route, name = 'Time') => {
    backend.on('GET /.*', { code: 200, msg: '', data: [], rows: [], total: 0 });
    const screen = await open(view);

    await screen.field(label).typeRange('2027-01-01', '2027-01-31');
    await screen.click('搜索');

    expect(backend.last(`GET ${route}`).query).toMatchObject({
      [`params[begin${name}]`]: '2027-01-01 00:00:00',
      [`params[end${name}]`]: '2027-01-31 23:59:59'
    });
  });
});
