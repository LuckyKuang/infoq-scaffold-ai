import CrudModal from '@/components/CrudModal';
import DictTag from '@/components/DictTag';
import ErrorBoundary from '@/components/ErrorBoundary';
import SvgIcon from '@/components/SvgIcon';
import { open } from '../../support/app';
import { navigations } from '../../support/browser';

describe('字典标签', () => {
  const options = [
    { label: '正常', value: '0', elTagType: 'success', elTagClass: '' },
    { label: '停用', value: '1', elTagType: 'danger', elTagClass: 'bold' },
    { label: '未知', value: '2', elTagType: 'default', elTagClass: '' },
    { label: '默认', value: '3', elTagType: '', elTagClass: null },
    { label: '自定义', value: '4', elTagType: 'default', elTagClass: 'big' },
    { label: '提醒', value: '5', elTagType: 'warning' },
    { label: '信息', value: '6', elTagType: 'info' }
  ] as unknown as DictDataOption[];
  const show = async (props: object) => {
    const screen = await open(DictTag as never, { props: { options, ...props } });
    return { text: screen.text(), tags: screen.findAll('.ant-tag').map((tag) => tag.className) };
  };

  it.each([
    ['0', '正常'],
    [0, '正常'],
    ['0,2', '正常未知'],
    [['0', 2], '正常未知'],
    [[], ''],
    ['', ''],
    [null, ''],
    [undefined, '']
  ])('%j 显示为“%s”', async (value, text) => {
    expect((await show({ value })).text.replace(/\s/g, '')).toBe(text);
  });

  it('按字典设置的样式显示；默认样式只显示文字', async () => {
    const colors = async (value: string) =>
      (await show({ value })).tags.map((name) => name.match(/ant-tag-(success|error|warning|processing|default)/)?.[1]);

    expect(await colors('0,1,5,4')).toEqual(['success', 'error', 'processing', 'warning']);
    expect(await colors('6')).toEqual(['default']);
    expect(await colors('2,3')).toEqual([]);
    expect((await show({ value: '1' })).tags).toEqual([expect.stringContaining('bold')]);
  });

  it('字典中没有的值原样显示，可以设置为不显示', async () => {
    expect((await show({ value: '2,8,9' })).text).toBe('未知 8 9');
    expect((await show({ value: 8 })).text).toBe('8');
    expect((await show({ value: '2,8', showValue: false })).text).toBe('未知');
  });

  it('字典尚未加载完成时不显示原始值', async () => {
    expect((await show({ value: '0', options: [] })).text).toBe('');
  });

  it('可以使用其他分隔符', async () => {
    expect((await show({ value: '2;3', separator: ';' })).text).toBe('未知 默认');
  });
});

describe('图标', () => {
  const show = async (iconClass?: string) => (await open(SvgIcon as never, { props: { iconClass } })).find('[role="img"]');

  it('按名称显示，可以使用后端菜单中的别名', async () => {
    expect((await show('redis')).getAttribute('aria-label')).toBe('redis');
    expect((await show('loginInfo')).querySelector('svg')).not.toBeNull();
  });

  it('使用文字颜色和指定的大小，没有可视范围的文件自动补上', async () => {
    const svg = (await show('user')).querySelector('svg')!;

    expect([svg.getAttribute('fill'), svg.getAttribute('width'), svg.getAttribute('viewBox')]).toEqual(['currentColor', '100%', '0 0 130 130']);
  });

  it.each([undefined, '#', 'not-found'])('图标为 %s 时不显示', async (name) => {
    expect(await show(name)).toBeUndefined();
  });

  it('图标文件中没有指向外部的样式', () => {
    const files = import.meta.glob('@/assets/icons/svg/*.svg', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;

    expect(Object.values(files).length).toBeGreaterThan(50);
    expect(Object.entries(files).filter(([, content]) => /url\(["']?\w/.test(content))).toEqual([]);
  });
});

it('内容较多的对话框在窗口中居中，内容区域可以滚动；页面指定的样式优先', async () => {
  const show = async (styles?: object) => {
    await open(CrudModal as never, { props: { open: true, title: '新增', styles } });
    return document.querySelector<HTMLElement>('.ant-modal-body')!.style;
  };

  const body = await show();
  expect(document.querySelector('.ant-modal-centered')).not.toBeNull();
  expect([body.overflowY, body.maxHeight]).toEqual(['auto', 'calc(-120px + 90vh)']);

  expect((await show({ body: { maxHeight: '10px' } })).maxHeight).toBe('10px');
  const computed = await show(() => ({ body: { maxHeight: '20px' } }));
  expect([computed.maxHeight, computed.overflowY]).toEqual(['20px', 'auto']);
});

it('页面渲染出错时说明情况，可以刷新', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const Broken = () => {
    throw new Error('渲染失败');
  };
  const screen = await open(() => (
    <ErrorBoundary>
      <Broken />
    </ErrorBoundary>
  ));
  expect(screen.text()).toContain('页面异常');
  expect(error).toHaveBeenCalledWith('App render error', expect.objectContaining({ message: '渲染失败' }), expect.anything());

  await screen.click('刷新页面');

  expect(navigations).toEqual(['reload']);
});
