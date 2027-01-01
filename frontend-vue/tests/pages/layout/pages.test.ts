import { useSettingsStore } from '@/store/modules/settings';
import { currentPath, open, router } from '../../support/app';
import { settle } from '../../support/screen';
import { openShell, pressText } from '../../support/shell';
import HomePage from '@/views/index.vue';

describe('错误页和首页', () => {
  it('没有的地址显示 404，可以返回首页', async () => {
    const screen = await openShell('/nowhere/at/all');
    expect(screen.text()).toContain('404错误!找不到网页！');

    await screen.click('返回首页');

    expect(currentPath()).toBe('/index');
  });

  describe('没有访问权限', () => {
    it('返回之前的页面', async () => {
      const screen = await openShell('/system/post');
      await router.push('/401');
      await settle();
      expect(screen.text()).toContain('您没有访问权限！');
      const back = vi.spyOn(router, 'go').mockImplementation(() => {});

      await screen.click('返回');

      expect(back).toHaveBeenCalledWith(-1);
    });

    it('没有可以返回的页面时回到首页', async () => {
      const screen = await openShell('/401?noGoBack=true');

      await screen.click('返回');

      expect(currentPath()).toBe('/index');
    });

    it('可以回首页', async () => {
      await openShell('/401');

      await pressText('.errPage-container a', '回首页');

      expect(currentPath()).toBe('/index');
    });
  });

  it.each([
    [false, /^animate__animated animate__fadeIn$/],
    [true, /^animate__animated animate__\w+$/]
  ])('开启随机动画为 %s 时切换页面使用相应的动画', async (enabled, name) => {
    await openShell('/system/post');
    useSettingsStore().animationEnable = enabled;
    await nextTick();
    const seen: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const { oldValue } of records) {
        const names = (oldValue ?? '').split(' ').filter((item) => item.startsWith('animate__'));
        // 两个样式名依次添加，只看完整的
        if (names.length === 2) seen.push(names.join(' '));
      }
    });
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });

    await router.push('/monitor/server');
    await settle();
    observer.disconnect();

    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((item) => name.test(item))).toBe(true);
  });

  it('首页显示系统介绍', async () => {
    const screen = await open(HomePage);

    expect(screen.text()).toContain('后台管理系统');
    expect(screen.buttons()).toEqual(['快速开始', '查看仓库', '更多', '后端手册', '管理端配置', '小程序开发', '部署指南']);
  });

  it('重定向地址转到目标页面并保留参数', async () => {
    await openShell('/redirect/system/post?status=0');

    expect(currentPath()).toBe('/system/post?status=0');
  });
});
