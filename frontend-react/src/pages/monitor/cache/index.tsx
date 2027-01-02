import { useEffect, useMemo, useRef, useState } from 'react';
import { DashboardOutlined, FundOutlined, PieChartOutlined } from '@ant-design/icons';
import { Card, Col, Row, Space } from 'antd';
import { getCache } from '@/api/monitor/cache';
import type { CacheVO } from '@/api/monitor/cache/types';
import echarts from '@/utils/echarts';
import modal from '@/utils/modal';

type Chart = ReturnType<typeof echarts.init>;

/** 在返回的元素中显示图表，并随它的大小调整。 */
const useChart = (option?: Parameters<Chart['setOption']>[0]) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!option) return;
    const element = ref.current!;
    let chart: Chart | undefined;
    // 在后台标签页中打开时元素没有大小，等到显示后再画
    const observer = new ResizeObserver(() => {
      if (!element.clientWidth) return;
      if (chart) {
        chart.resize();
      } else {
        chart = echarts.init(element, 'macarons');
        chart.setOption(option);
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      chart?.dispose();
    };
  }, [option]);
  return ref;
};

const commandOption = ({ commandStats }: CacheVO) => ({
  tooltip: {
    trigger: 'item',
    formatter: '{a} <br/>{b} : {c} ({d}%)'
  },
  series: [
    {
      name: '命令',
      type: 'pie',
      roseType: 'radius',
      radius: [15, 95],
      center: ['50%', '38%'],
      // 深色和浅色背景下都能看清
      label: { color: '#808080' },
      data: commandStats,
      animationEasing: 'cubicInOut',
      animationDuration: 1000
    }
  ]
});

const memoryOption = ({ info }: CacheVO) => ({
  tooltip: {
    formatter: `{b} <br/>{a} : ${info.used_memory_human}`
  },
  series: [
    {
      name: '峰值',
      type: 'gauge',
      min: 0,
      max: 1000,
      axisLabel: { color: 'inherit' },
      title: { color: 'inherit' },
      detail: {
        color: 'inherit',
        formatter: info.used_memory_human
      },
      data: [{ value: Number.parseFloat(info.used_memory_human), name: '内存消耗' }]
    }
  ]
});

/** 云服务商提供的 Redis 可能缺少部分信息，缺少时显示“-”。 */
const shown = (value: string | undefined, format = (text: string) => text) => (value === undefined ? '-' : format(value));

const describe = ({ info, dbSize }: CacheVO) => [
  [
    ['Redis版本', shown(info.redis_version)],
    ['运行模式', shown(info.redis_mode, (mode) => (mode === 'standalone' ? '单机' : '集群'))],
    ['端口', shown(info.tcp_port)],
    ['客户端数', shown(info.connected_clients)]
  ],
  [
    ['运行时间(天)', shown(info.uptime_in_days)],
    ['使用内存', shown(info.used_memory_human)],
    ['使用CPU', shown(info.used_cpu_user_children, (seconds) => Number.parseFloat(seconds).toFixed(2))],
    ['内存配置', shown(info.maxmemory_human)]
  ],
  [
    ['AOF是否开启', shown(info.aof_enabled, (enabled) => (enabled === '0' ? '否' : '是'))],
    ['RDB是否成功', shown(info.rdb_last_bgsave_status)],
    ['Key数量', dbSize],
    ['网络入口/出口', `${shown(info.instantaneous_input_kbps)}kps/${shown(info.instantaneous_output_kbps)}kps`]
  ]
];

export default function CachePage() {
  const [cache, setCache] = useState<CacheVO>();
  const commandRef = useChart(useMemo(() => cache && commandOption(cache), [cache]));
  const memoryRef = useChart(useMemo(() => cache && memoryOption(cache), [cache]));

  useEffect(() => {
    const loadCache = async () => {
      modal.loading('正在加载缓存监控数据，请稍候！');
      try {
        const response = await getCache();
        setCache(response.data);
      } finally {
        modal.closeLoading();
      }
    };

    loadCache();
  }, []);

  return (
    <div className="cache-monitor-page">
      <Row gutter={[10, 10]}>
        <Col span={24} className="card-box">
          <Card
            hoverable
            title={
              <Space size={8}>
                <DashboardOutlined />
                <span>基本信息</span>
              </Space>
            }
          >
            <div className="cache-basic-table">
              <table>
                <tbody>
                  {cache &&
                    describe(cache).map((cells, index) => (
                      <tr key={index}>
                        {cells.flatMap(([label, value]) => [
                          <td key={label} className="label">
                            {label}
                          </td>,
                          <td key={`${label}-value`}>{value}</td>
                        ])}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Card>
        </Col>

        <Col xs={24} md={12} className="card-box">
          <Card
            hoverable
            title={
              <Space size={8}>
                <PieChartOutlined />
                <span>命令统计</span>
              </Space>
            }
          >
            <div ref={commandRef} style={{ height: 420 }} />
          </Card>
        </Col>

        <Col xs={24} md={12} className="card-box">
          <Card
            hoverable
            title={
              <Space size={8}>
                <FundOutlined />
                <span>内存信息</span>
              </Space>
            }
          >
            <div ref={memoryRef} style={{ height: 420 }} />
          </Card>
        </Col>
      </Row>
    </div>
  );
}
