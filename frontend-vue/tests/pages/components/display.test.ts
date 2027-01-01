import DictTag from '@/components/DictTag/index.vue';
import IconSelect from '@/components/IconSelect/index.vue';
import ImagePreview from '@/components/ImagePreview/index.vue';
import Pagination from '@/components/Pagination/index.vue';
import RightToolbar from '@/components/RightToolbar/index.vue';
import { open } from '../../support/app';
import { settle } from '../../support/screen';

describe('字典标签', () => {
  const options = [
    { label: '正常', value: '0', elTagType: 'success', elTagClass: '' },
    { label: '停用', value: '1', elTagType: 'danger', elTagClass: 'bold' },
    { label: '未知', value: '2', elTagType: 'default', elTagClass: '' },
    { label: '默认', value: '3', elTagType: '', elTagClass: null },
    { label: '自定义', value: '4', elTagType: 'default', elTagClass: 'big' }
  ] as unknown as DictDataOption[];
  const show = async (props: object) => {
    const screen = await open(DictTag, { props: { options, ...props } });
    return { text: screen.text(), tags: [...document.querySelectorAll('.el-tag')].map((tag) => tag.className) };
  };

  it.each([
    ['0', '正常'],
    [0, '正常'],
    ['0,1', '正常 停用'],
    [['0', 1], '正常 停用'],
    [[], ''],
    ['', ''],
    [null, ''],
    [undefined, '']
  ])('%j 显示为“%s”', async (value, text) => {
    expect((await show({ value })).text).toBe(text);
  });

  it('按字典设置的样式显示；默认样式只显示文字', async () => {
    expect((await show({ value: '1' })).tags).toEqual([expect.stringMatching(/el-tag--danger.*bold/)]);
    expect((await show({ value: '2,3' })).tags).toEqual([]);
    expect((await show({ value: '4' })).tags).toEqual([expect.stringMatching(/el-tag--primary.*big/)]);
  });

  it('字典中没有的值原样显示，可以设置为不显示', async () => {
    expect((await show({ value: '0,8,9' })).text).toBe('正常 8 9');
    expect((await show({ value: 8 })).text).toBe('8');
    expect((await show({ value: '0,8', showValue: false })).text).toBe('正常');
  });

  it('字典尚未加载完成时不显示原始值', async () => {
    expect((await show({ value: '0', options: [] })).text).toBe('');
  });

  it('可以使用其他分隔符', async () => {
    expect((await show({ value: '0;1', separator: ';' })).text).toBe('正常 停用');
  });
});

describe('图片预览', () => {
  const image = () => document.querySelector<HTMLElement>('.el-image')!;
  const load = async () => {
    image().querySelector('img')!.dispatchEvent(new Event('load'));
    await settle();
  };

  it('显示第一张图片，点击后可以查看全部', async () => {
    await open(ImagePreview, { props: { src: 'https://oss/a.png,https://oss/b.png, ', width: 100, height: '50%' } });
    expect(image().querySelector('img')!.src).toBe('https://oss/a.png');
    expect([image().style.width, image().style.height]).toEqual(['100px', '50%']);

    await load();
    image().querySelector('img')!.click();
    await settle();

    const viewing = () => document.querySelector<HTMLImageElement>('.el-image-viewer__img')!.src;
    expect(viewing()).toBe('https://oss/a.png');
    document.querySelector<HTMLElement>('.el-image-viewer__next')!.click();
    await settle();
    expect(viewing()).toBe('https://oss/b.png');
  });

  it('没有图片或加载失败时显示占位图标', async () => {
    await open(ImagePreview, { props: { width: '20px', height: 30 } });
    expect([image().style.width, image().style.height]).toEqual(['20px', '30px']);

    image().querySelector('img')?.dispatchEvent(new Event('error'));
    await settle();

    expect(document.querySelector('.image-slot svg')).not.toBeNull();
  });
});

describe('分页', () => {
  const openWith = async (props: object) => {
    const changes: unknown[] = [];
    const state = reactive({ page: 1, limit: 10 });
    const screen = await open({
      render: () =>
        h(Pagination, {
          total: 95,
          ...props,
          page: state.page,
          limit: state.limit,
          'onUpdate:page': (page: number) => (state.page = page),
          'onUpdate:limit': (limit: number) => (state.limit = limit),
          onPagination: (value: unknown) => changes.push(value)
        })
    });
    return { screen, state, changes };
  };

  it('翻页和修改每页条数时通知页面；超出范围时回到第一页', async () => {
    const { screen, state, changes } = await openWith({});

    await screen.goToPage(2);
    await screen.pageSize(20);
    expect(state).toEqual({ page: 2, limit: 20 });

    await screen.goToPage(5);
    await screen.pageSize(50);
    expect(state).toEqual({ page: 1, limit: 50 });
    expect(changes).toContainEqual({ page: 2, limit: 10 });
    expect(changes).toContainEqual({ page: 2, limit: 20 });
    expect(changes.at(-1)).toEqual({ page: 1, limit: 50 });
  });

  it.each([
    [true, 0],
    [false, 500]
  ])('自动回到顶部为 %s 时，翻页后滚动位置为 %i', async (autoScroll, top) => {
    const { screen } = await openWith({ autoScroll });
    document.documentElement.scrollTop = 500;

    await screen.goToPage(2);
    await vi.waitFor(() => expect(document.documentElement.scrollTop).toBe(top));
    document.documentElement.scrollTop = 500;
    await screen.pageSize(20);

    await vi.waitFor(() => expect(document.documentElement.scrollTop).toBe(top));
  });

  it('可以隐藏', async () => {
    await openWith({ hidden: true });

    expect(document.querySelector('.pagination-container')!.classList.contains('hidden')).toBe(true);
  });
});

describe('表格工具栏', () => {
  it('没有查询条件的页面不显示搜索按钮，间距为 0 时不留边距', async () => {
    const screen = await open(RightToolbar, { props: { search: false, gutter: 0 } });

    expect(screen.buttons()).toEqual(['刷新']);
    expect(document.querySelector<HTMLElement>('.top-right-btn')!.style.marginRight).toBe('');
  });

  it('显示搜索和列设置', async () => {
    const screen = await open(RightToolbar, { props: { showSearch: false, columns: [{ key: 0, label: '名称', visible: true, children: [] }] } });

    expect(screen.buttons()).toEqual(['显示搜索', '刷新']);
    expect(document.querySelector('.show-btn button')).not.toBeNull();
    expect(document.querySelector<HTMLElement>('.top-right-btn')!.style.marginRight).toBe('5px');
  });
});

describe('图标选择', () => {
  it('点击输入框或箭头打开；查找后清空时恢复全部图标', async () => {
    const choices: string[] = [];
    const screen = await open(IconSelect, { props: { modelValue: 'user', 'onUpdate:modelValue': (name: string) => choices.push(name) } });
    const popper = () => document.querySelector<HTMLElement>('.el-popover')!;
    const isOpen = () => popper().style.display !== 'none';
    const icons = () => popper().querySelectorAll('.icon-item').length;
    expect(isOpen()).toBe(false);

    await screen.press('[placeholder="点击选择图标"]');
    expect(isOpen()).toBe(true);
    await screen.press('.cursor-pointer');
    expect(isOpen()).toBe(false);
    await screen.press('.cursor-pointer');

    const all = icons();
    expect(popper().querySelectorAll('.icon-item.active')).toHaveLength(1);
    await screen.input('搜索图标', 'user');
    expect(icons()).toBeLessThan(all);
    await screen.input('搜索图标', '');
    expect(icons()).toBe(all);
    await screen.press('.icon-item.active');
    expect(choices).toEqual(['user']);
    expect(isOpen()).toBe(false);
  });
});
