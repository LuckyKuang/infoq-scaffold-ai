import { getInstanceByDom } from 'echarts/core';
import CachePage from '@/pages/monitor/cache';
import DataSourcePage from '@/pages/monitor/dataSource';
import ServerPage from '@/pages/monitor/server';
import { closeApp, open } from '../../support/app';
import { backend, fail, ok } from '../../support/backend';
import { resizeTo } from '../../support/browser';
import { appears } from '../../support/form';
import { messages, settle } from '../../support/screen';

const cells = (row: Element) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent!.replace(/\s+/g, ' ').trim());
/** 每张卡片的标题，以及其中表格的全部文字。 */
const cards = (): Record<string, string[][]> =>
  Object.fromEntries(
    [...document.querySelectorAll('.ant-card')].map((card) => [
      card.querySelector('.ant-card-head-title')?.textContent!.trim(),
      [...card.querySelectorAll('tr:not([aria-hidden])')].map(cells)
    ])
  );
const danger = () =>
  [...document.querySelectorAll<HTMLElement>('[style*="color"]')]
    .filter((element) => element.style.color === 'var(--iq-danger)')
    .map((element) => element.textContent);
/** 返回应答，并记录请求期间是否显示了加载提示。 */
const replyAfter = (reply: unknown, text: string) => {
  const shown: unknown[] = [];
  return {
    shown,
    reply: async () => {
      shown.push(await appears(() => messages().includes(text)));
      return reply;
    }
  };
};

describe('服务监控', () => {
  const loading = '正在加载服务监控数据，请稍候！';
  const server = {
    cpu: { cpuNum: 8, used: 12.5, sys: 3.456, wait: 0, free: 84 },
    mem: { total: 16, used: 13, free: 3, usage: 80 },
    jvm: {
      total: 512,
      max: 1024,
      used: 400,
      free: 112,
      usage: 79.99,
      name: 'OpenJDK',
      version: '25',
      startTime: '2027-01-01 08:00:00',
      runTime: '1天2小时'
    },
    sys: { osName: 'Linux', osArch: 'amd64' },
    sysFiles: [
      { dirName: '/', sysTypeName: 'ext4', typeName: 'root', total: '100 GB', free: '5 GB', used: '95 GB', usage: 95 },
      { dirName: '/data', sysTypeName: null, typeName: '', total: '1 TB', free: '1 TB', used: '0 B', usage: 0 }
    ]
  };

  it('显示各项指标，使用率达到 80% 时突出显示', async () => {
    const { shown, reply } = replyAfter(ok(server), loading);
    backend.on('GET /monitor/server', reply);

    await open(ServerPage);

    expect(shown).toEqual([true]);
    expect(messages()).toEqual([]);
    expect(cards()).toEqual({
      CPU: [
        ['核心数', '8'],
        ['用户使用率', '12.50%'],
        ['系统使用率', '3.46%'],
        ['IO 等待率', '0.00%'],
        ['空闲率', '84.00%']
      ],
      内存: [
        ['指标', '系统内存', 'JVM'],
        ['总量', '16 GB', '512 MB'],
        ['已用', '13 GB', '400 MB'],
        ['剩余', '3 GB', '112 MB'],
        ['使用率', '80.00%', '79.99%']
      ],
      服务器信息: [['操作系统', 'Linux', '系统架构', 'amd64']],
      'Java 虚拟机': [
        ['虚拟机名称', 'OpenJDK', 'Java 版本', '25'],
        ['启动时间', '2027-01-01 08:00:00', '运行时长', '1天2小时']
      ],
      磁盘状态: [
        ['盘符路径', '文件系统', '磁盘类型', '总大小', '可用大小', '已用大小', '已用百分比'],
        ['/', 'ext4', 'root', '100 GB', '5 GB', '95 GB', '95.00%'],
        ['/data', '-', '-', '1 TB', '1 TB', '0 B', '0.00%']
      ]
    });
    expect(danger()).toEqual(['80.00%', '95.00%']);
  });

  it('没有磁盘信息时明确说明', async () => {
    backend.on('GET /monitor/server', ok({ ...server, sysFiles: [] }));

    const screen = await open(ServerPage);

    expect(screen.text()).toContain('暂无磁盘数据');
    expect(screen.find('.ant-alert')).toBeUndefined();
  });

  it.each([
    ['读取失败', fail('服务器监控数据采集失败'), '服务器监控数据采集失败'],
    ['应答格式错误', ok({ ...server, sysFiles: undefined }), '服务监控响应 sysFiles 必须是数组']
  ])('%s时在页面上显示原因', async (_name, reply, message) => {
    backend.on('GET /monitor/server', reply);

    const screen = await open(ServerPage);

    expect(screen.find('.ant-alert-title')!.textContent).toBe(message);
    expect(messages()).not.toContain(loading);
  });
});

describe('连接池监控', () => {
  const loading = '正在加载连接池监控数据，请稍候！';
  const pool = {
    name: 'master',
    dbType: 'MySQL',
    metricsReady: true,
    running: true,
    activeConnections: 3,
    idleConnections: 7,
    totalConnections: 10,
    threadsAwaitingConnection: 0,
    maximumPoolSize: 20,
    usagePercent: 15,
    state: 'RUNNING'
  };
  const summary = {
    dataSourceCount: 2,
    activeConnections: 3,
    idleConnections: 7,
    totalConnections: 10,
    maximumPoolSize: 40,
    threadsAwaitingConnection: 1
  };

  it('显示汇总和每个连接池；未初始化的指标显示为 0', async () => {
    const { shown, reply } = replyAfter(
      ok({
        summary,
        items: [
          { ...pool, threadsAwaitingConnection: 2 },
          {
            ...pool,
            name: 'slave',
            dbType: 'PostgreSQL',
            running: false,
            activeConnections: null,
            idleConnections: null,
            totalConnections: null,
            threadsAwaitingConnection: null,
            usagePercent: null,
            state: 'UNINITIALIZED'
          }
        ]
      }),
      loading
    );
    backend.on('GET /monitor/dataSource', reply);

    await open(DataSourcePage);

    expect(shown).toEqual([true]);
    expect(messages()).toEqual([]);
    expect([...document.querySelectorAll('.ant-statistic')].map((card) => card.textContent)).toEqual([
      '数据源数2',
      '活跃连接3',
      '空闲连接7',
      '等待线程1'
    ]);
    expect(cards()['连接池监控']).toEqual([
      ['数据源', '状态', '连接概览', '池容量', '等待线程', '占用率'],
      ['masterMySQL', '运行中连接池已启动', '活跃 3空闲 7总数 10', '最大 20等待 2', '2', '15.00%'],
      ['slavePostgreSQL', '未初始化连接池未启动', '活跃 0空闲 0总数 0', '最大 20等待 0', '0', '0.00%']
    ]);
  });

  it('按占用率和状态突出显示', async () => {
    const items = [
      ['RUNNING', 79.99],
      ['BUSY', 80],
      ['BUSY', 89.99],
      ['SATURATED', 90]
    ].map(([state, usagePercent], index) => ({ ...pool, name: `pool${index}`, state, usagePercent }));
    backend.on('GET /monitor/dataSource', ok({ summary, items }));

    await open(DataSourcePage);

    const tags = [...document.querySelectorAll('td .ant-tag')].map((tag) => [
      tag.textContent,
      tag.className.match(/ant-tag-(success|orange|error)/)![1]
    ]);
    expect(tags).toEqual([
      ['运行中', 'success'],
      ['繁忙', 'orange'],
      ['繁忙', 'orange'],
      ['饱和', 'error']
    ]);
    const bars = [...document.querySelectorAll('.ant-progress')];
    expect(bars.map((bar) => [bar.className.match(/ant-progress-status-(\w+)/)![1], bar.getAttribute('aria-valuenow')])).toEqual([
      ['normal', '79.99'],
      ['normal', '80'],
      ['normal', '89.99'],
      ['exception', '90']
    ]);
    expect(danger()).toEqual(['80.00%', '89.99%', '90.00%']);
  });

  it('没有连接池时明确说明', async () => {
    backend.on('GET /monitor/dataSource', ok({ summary: { ...summary, dataSourceCount: 0 }, items: [] }));

    const screen = await open(DataSourcePage);

    expect(screen.text()).toContain('暂无连接池数据');
    expect(screen.find('.ant-alert')).toBeUndefined();
  });

  it.each([
    ['读取失败', fail('datasource monitor collection failed'), 'datasource monitor collection failed'],
    ['应答格式错误', ok({ summary }), '连接池监控响应 items 必须是数组']
  ])('%s时在页面上显示原因', async (_name, reply, message) => {
    backend.on('GET /monitor/dataSource', reply);

    const screen = await open(DataSourcePage);

    expect(screen.find('.ant-alert-title')!.textContent).toBe(message);
    expect(messages()).not.toContain(loading);
  });
});

describe('缓存监控', () => {
  const info = {
    redis_version: '8.2.0',
    redis_mode: 'standalone',
    tcp_port: '6379',
    connected_clients: '5',
    uptime_in_days: '12',
    used_memory_human: '123.45M',
    used_cpu_user_children: '3.14159',
    maxmemory_human: '1G',
    aof_enabled: '0',
    rdb_last_bgsave_status: 'ok',
    instantaneous_input_kbps: '1.5',
    instantaneous_output_kbps: '2.5'
  };
  const commandStats = [
    { name: 'get', value: '20' },
    { name: 'set', value: '10' }
  ];
  const serve = (more = {}, dbSize = 128) => backend.on('GET /monitor/cache', ok({ info: { ...info, ...more }, dbSize, commandStats }));
  const canvases = () => [...document.querySelectorAll<HTMLElement>('.ant-card-body > div[style*="height"]')];
  const charts = () => canvases().flatMap((element) => getInstanceByDom(element) ?? []);
  /** 打开页面并让图表区域显示出来。 */
  const openCharts = async () => {
    await open(CachePage);
    for (const element of canvases()) resizeTo(element, 400, 420);
    return charts();
  };

  it('显示运行信息', async () => {
    const { shown, reply } = replyAfter(ok({ info, dbSize: 128, commandStats }), '正在加载缓存监控数据，请稍候！');
    backend.on('GET /monitor/cache', reply);

    await open(CachePage);

    expect(shown).toEqual([true]);
    expect(messages()).toEqual([]);
    expect(cards()['基本信息']).toEqual([
      ['Redis版本', '8.2.0', '运行模式', '单机', '端口', '6379', '客户端数', '5'],
      ['运行时间(天)', '12', '使用内存', '123.45M', '使用CPU', '3.14', '内存配置', '1G'],
      ['AOF是否开启', '否', 'RDB是否成功', 'ok', 'Key数量', '128', '网络入口/出口', '1.5kps/2.5kps']
    ]);
  });

  it('集群模式、开启 AOF、没有数据的缓存', async () => {
    serve({ redis_mode: 'cluster', aof_enabled: '1' }, 0);

    await open(CachePage);

    const [first, , third] = cards()['基本信息'];
    expect([first[3], third[1], third[5]]).toEqual(['集群', '是', '0']);
  });

  it('缺少的信息显示为“-”', async () => {
    backend.on('GET /monitor/cache', ok({ info: {}, dbSize: 1, commandStats: [] }));

    await open(CachePage);

    expect(cards()['基本信息'].map((row) => row.filter((_, index) => index % 2))).toEqual([
      ['-', '-', '-', '-'],
      ['-', '-', '-', '-'],
      ['-', '-', '1', '-kps/-kps']
    ]);
  });

  it('图表显示命令次数和内存用量，并随页面调整大小', async () => {
    serve();
    const [commands, memory] = await openCharts();

    const series = [commands, memory].map((chart) => (chart.getOption() as { series: any[] }).series[0]);
    expect(series[0]).toMatchObject({ type: 'pie', name: '命令', data: commandStats });
    expect(series[1]).toMatchObject({
      type: 'gauge',
      axisLabel: { color: 'inherit' },
      title: { color: 'inherit' },
      detail: { color: 'inherit', formatter: '123.45M' },
      data: [{ value: 123.45, name: '内存消耗' }]
    });
    expect(memory.getOption().tooltip).toMatchObject([{ formatter: '{b} <br/>{a} : 123.45M' }]);

    resizeTo(canvases()[0], 800, 420);
    expect([commands.getWidth(), memory.getWidth()]).toEqual([800, 400]);
  });

  it('在后台标签页中打开时，显示后才画图；再次隐藏时保持大小', async () => {
    serve();
    await open(CachePage);
    for (const element of canvases()) resizeTo(element, 0, 0);
    expect(charts()).toEqual([]);

    resizeTo(canvases()[0], 400, 420);
    const [chart] = charts();
    resizeTo(canvases()[0], 0, 0);

    expect(chart.getWidth()).toBe(400);
  });

  it('离开页面后释放图表，不再响应大小变化', async () => {
    serve();
    const opened = await openCharts();
    const elements = canvases();

    await closeApp();
    for (const element of elements) resizeTo(element, 800, 420);

    expect(opened.map((chart) => chart.isDisposed())).toEqual([true, true]);
    expect(elements.map((element) => getInstanceByDom(element))).toEqual([undefined, undefined]);
  });

  it('读取失败时提示，不显示图表', async () => {
    backend.on('GET /monitor/cache', fail('缓存不可用'));

    await open(CachePage);

    expect(messages()).toEqual(['缓存不可用']);
    expect(charts()).toEqual([]);
  });

  it('读取完成前离开页面时不再创建图表', async () => {
    let answer!: (value: unknown) => void;
    backend.on('GET /monitor/cache', () => new Promise((resolve) => (answer = resolve)));
    await open(CachePage);

    await closeApp();
    answer(ok({ info, dbSize: 1, commandStats }));
    await settle();

    expect(charts()).toEqual([]);
    expect(messages()).toEqual([]);
  });
});
