import OnlinePage from '@/pages/monitor/online';
import { open } from '../../support/app';
import { backend, fail, offline, ok, page } from '../../support/backend';
import { appears } from '../../support/form';
import { confirm, confirmation, dismiss, messages } from '../../support/screen';

const user = (number: number) => ({
  tokenId: `token-${number}`,
  userName: `user${number}`,
  clientKey: 'pc',
  deviceType: 'pc',
  deptName: '研发部',
  ipaddr: '127.0.0.1',
  loginLocation: '内网IP',
  os: 'macOS',
  browser: 'Chrome',
  loginTime: 1798763400000
});
const users = (count: number) => page(Array.from({ length: count }, (_, index) => user(index + 1)));

describe('在线用户', () => {
  beforeEach(() => backend.on('GET /monitor/online/list', users(11)));

  const openPage = async () => {
    const screen = await open(OnlinePage);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /monitor/online/list').query;

  it('列出在线用户，翻页后序号连续', async () => {
    const screen = await open(OnlinePage);

    expect(screen.rows()).toHaveLength(10);
    expect(screen.rows()[0].values()).toEqual({
      序号: '1',
      会话编号: 'token-1',
      登录名称: 'user1',
      客户端: 'pc',
      设备类型: 'PC',
      所属部门: '研发部',
      主机: '127.0.0.1',
      登录地点: '内网IP',
      操作系统: 'macOS',
      浏览器: 'Chrome',
      登录时间: expect.stringMatching(/^202\d-\d\d-\d\d \d\d:\d\d:\d\d$/)
    });

    await screen.goToPage(2);
    expect(screen.rows().map((row) => [row.cell('序号'), row.cell('登录名称')])).toEqual([['11', 'user11']]);

    await screen.pageSize(20);
    expect(screen.rows()).toHaveLength(11);
  });

  it('没有强退权限时不显示操作', async () => {
    const screen = await open(OnlinePage, { permissions: ['monitor:online:list'], roles: ['common'] });

    expect(screen.rows()[0].buttons()).toEqual([]);
  });

  it('按条件查询，从第一页开始；重置后恢复', async () => {
    const screen = await openPage();
    await screen.goToPage(2);

    await screen.fill({ 登录地址: '127', 用户名称: 'user' });
    await screen.click('搜索');
    expect(query()).toMatchObject({ ipaddr: '127', userName: 'user' });
    expect(screen.rows()[0].cell('序号')).toBe('1');

    await screen.click('重置');
    expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
    expect(screen.values('登录地址', '用户名称')).toEqual({ 登录地址: '', 用户名称: '' });
  });

  it.each(['登录地址', '用户名称'])('在“%s”中按回车开始查询', async (label) => {
    const screen = await openPage();
    await screen.goToPage(2);
    backend.forget();
    await screen.fill({ [label]: 'x' });
    // 输入时不查询
    expect(backend.calls()).toEqual([]);

    await screen.field(label).enter();

    expect(Object.values(query())).toContain('x');
    // 从第一页开始显示
    expect(screen.rows()[0].cell('序号')).toBe('1');
  });

  it('没有数据时显示共 0 条，查询失败后可以继续操作', async () => {
    backend.on('GET /monitor/online/list', page([]));
    const screen = await open(OnlinePage);
    expect(screen.text()).toContain('共 0 条');

    let loading: unknown;
    backend.on('GET /monitor/online/list', async () => {
      loading = await appears(screen.isLoading);
      return offline();
    });
    await screen.click('搜索');

    expect(loading).toBe(true);
    expect(screen.isLoading()).toBe(false);
  });

  it('确认后强退用户；最后一页没有数据时回到前一页', async () => {
    const screen = await openPage();
    backend.on('DELETE /monitor/online/:token', () => {
      backend.on('GET /monitor/online/list', users(10));
      return ok();
    });
    await screen.goToPage(2);
    await screen.row('user11').click('强退');
    expect(confirmation()).toBe('是否确认强退名称为 "user11" 的用户？');
    await dismiss();
    expect(backend.calls()).toEqual([]);

    await screen.row('user11').click('强退');
    await confirm();

    expect(backend.last('DELETE /monitor/online/:token').params.token).toBe('token-11');
    expect(messages()).toEqual(['强退成功']);
    expect(screen.rows()).toHaveLength(10);
  });

  it('强退失败时显示原因', async () => {
    backend.on('DELETE /monitor/online/:token', fail('会话不存在'));
    const screen = await openPage();

    await screen.row('user1').click('强退');
    await confirm();

    expect(messages()).toEqual(['会话不存在']);
    expect(backend.calls('GET /monitor/online/list')).toEqual([]);
  });
});
