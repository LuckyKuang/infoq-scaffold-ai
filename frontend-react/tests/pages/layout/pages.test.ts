import NoAccessPage from '@/pages/error/401';
import NotFoundPage from '@/pages/error/404';
import HomePage from '@/pages/index';
import { currentPath, open } from '../../support/app';
import { directory, menu, openShell, pressText } from '../../support/shell';

describe('错误页和首页', () => {
  it('菜单中没有的地址显示 404，可以返回首页', async () => {
    const screen = await openShell('/nowhere/at/all');
    expect(screen.text()).toContain('404错误!找不到网页！');

    await screen.click('返回首页');

    expect(currentPath()).toBe('/index');
  });

  it('有页面文件但没有分配菜单的地址同样显示 404', async () => {
    const screen = await openShell('/system/user', { menus: [] });

    expect(screen.text()).toContain('404错误');
  });

  it('没有访问权限时说明原因，可以回首页', async () => {
    const screen = await openShell('/401?noGoBack=true');
    expect(screen.text()).toContain('您没有访问权限！');

    await screen.click('返回');
    expect(currentPath()).toBe('/index');

    await openShell('/401');
    await pressText('.error-401-container a', '回首页');
    expect(currentPath()).toBe('/index');
  });

  it('没有登录时也能看到错误说明', async () => {
    expect((await open(NotFoundPage, { permissions: null })).text()).toContain('404错误!找不到网页！');
    expect((await open(NoAccessPage, { permissions: null })).text()).toContain('您没有访问权限！');
  });

  it('没有访问权限时可以返回之前的页面', async () => {
    const back = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const screen = await open(NoAccessPage, { at: '/401' });

    await screen.click('返回');

    expect(back).toHaveBeenCalledWith(-1);
  });

  it('首页显示系统介绍', async () => {
    const screen = await open(HomePage);

    expect(screen.text()).toContain('后台管理系统');
    expect(screen.buttons().length).toBeGreaterThan(0);
  });

  it('重定向地址转到目标页面并保留参数', async () => {
    await openShell('/redirect/system/post?status=0');

    expect(currentPath()).toBe('/system/post?status=0');
  });

  it.each([
    ['/redirect/', '/index'],
    ['/redirect//system/post', '/system/post']
  ])('重定向地址 %s 进入 %s', async (address, path) => {
    await openShell(address);

    expect(currentPath()).toBe(path);
  });

  it('目录进入第一个可以显示的页面，跳过隐藏的页面和外部链接', async () => {
    const children = [
      menu('Hidden', 'hidden', 'system/role/index', '隐藏', { hidden: true }),
      menu('Site', 'https://example.com', 'Layout', '外部链接'),
      menu('Post', 'post', 'system/post/index', '岗位管理')
    ];

    await openShell('/docs', { menus: [directory('Docs', '/docs', '文档', children)] });

    expect(currentPath()).toBe('/docs/post');
  });
});
