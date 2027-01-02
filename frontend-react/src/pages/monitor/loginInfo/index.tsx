import { useCallback, useEffect, useState } from 'react';
import { DeleteOutlined, DownloadOutlined, ReloadOutlined, SearchOutlined, UnlockOutlined } from '@ant-design/icons';
import { Button, Card, Col, Form, Input, Row, Select, Space, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import useDictOptions from '@/hooks/useDictOptions';
import { cleanLoginInfo, delLoginInfo, list, unlockLoginInfo } from '@/api/monitor/loginInfo';
import type { LoginInfoQuery, LoginInfoVO } from '@/api/monitor/loginInfo/types';
import DictTag from '@/components/DictTag';
import DateRangePicker, { type DateRange } from '@/components/DateRangePicker';
import Pagination from '@/components/Pagination';
import RightToolbar from '@/components/RightToolbar';
import modal from '@/utils/modal';
import auth from '@/utils/permission';
import { addDateRange } from '@/utils/scaffold';
import { download } from '@/utils/request';
import { sortableBy, sortedBy } from '@/utils/table-sort';

const initialQuery: LoginInfoQuery = {
  pageNum: 1,
  pageSize: 10,
  ipaddr: '',
  userName: '',
  status: '',
  orderByColumn: 'loginTime',
  isAsc: 'descending'
};

export default function LoginInfoPage() {
  const [query, setQuery] = useState<LoginInfoQuery>(initialQuery);
  const [dateRange, setDateRange] = useState<DateRange>(null);
  const [loading, setLoading] = useState(false);
  const [showSearch, setShowSearch] = useState(true);
  const [listData, setListData] = useState<LoginInfoVO[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<LoginInfoVO[]>([]);
  const selectedIds = selected.map((item) => item.infoId);
  const dict = useDictOptions('sys_device_type', 'sys_common_status');

  const loadList = useCallback(async (nextQuery: LoginInfoQuery, nextRange: DateRange) => {
    setLoading(true);
    try {
      const response = await list(addDateRange(nextQuery, nextRange));
      setListData(response.rows);
      setTotal(response.total);
      setSelected([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadList(initialQuery, null);
  }, [loadList]);

  const columns: ColumnsType<LoginInfoVO> = [
    {
      title: '访问编号',
      dataIndex: 'infoId',
      align: 'center'
    },
    {
      title: '用户名称',
      dataIndex: 'userName',
      align: 'center',
      ellipsis: true,
      ...sortableBy('userName', query)
    },
    {
      title: '客户端',
      dataIndex: 'clientKey',
      width: 90,
      align: 'center',
      ellipsis: true
    },
    {
      title: '设备类型',
      dataIndex: 'deviceType',
      width: 90,
      align: 'center',
      render: (value: string) => <DictTag options={dict.sys_device_type} value={value} />
    },
    {
      title: '地址',
      dataIndex: 'ipaddr',
      align: 'center',
      ellipsis: true
    },
    {
      title: '登录地点',
      dataIndex: 'loginLocation',
      align: 'center',
      ellipsis: true
    },
    {
      title: '操作系统',
      dataIndex: 'os',
      align: 'center',
      ellipsis: true
    },
    {
      title: '浏览器',
      dataIndex: 'browser',
      align: 'center',
      ellipsis: true
    },
    {
      title: '登录状态',
      dataIndex: 'status',
      width: 90,
      align: 'center',
      render: (value: string) => <DictTag options={dict.sys_common_status} value={value} />
    },
    {
      title: '描述',
      dataIndex: 'msg',
      align: 'center',
      ellipsis: true
    },
    {
      title: '访问时间',
      dataIndex: 'loginTime',
      width: 180,
      align: 'center',
      ...sortableBy('loginTime', query)
    }
  ];

  const handleDelete = async () => {
    const confirmed = await modal.confirm(`是否确认删除访问编号为 "${selectedIds.join(',')}" 的数据项？`);
    if (!confirmed) {
      return;
    }
    await delLoginInfo(selectedIds);
    modal.msgSuccess('删除成功');
    loadList(query, dateRange);
  };

  const handleUnlock = async () => {
    const [{ userName }] = selected;
    const confirmed = await modal.confirm(`是否确认解锁用户 "${userName}"？`);
    if (!confirmed) {
      return;
    }
    await unlockLoginInfo(userName);
    modal.msgSuccess(`用户 ${userName} 解锁成功`);
  };

  return (
    <Space orientation="vertical" size={12} style={{ width: '100%' }}>
      {showSearch && (
        <Card>
          <Form layout="inline" className="query-form">
            <Row gutter={16} style={{ width: '100%' }}>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="登录地址" style={{ width: '100%', marginBottom: 12 }}>
                  <Input
                    allowClear
                    placeholder="请输入登录地址"
                    value={query.ipaddr}
                    onChange={(event) => setQuery((prev) => ({ ...prev, ipaddr: event.target.value }))}
                    onPressEnter={() => {
                      const next = { ...query, pageNum: 1 };
                      setQuery(next);
                      loadList(next, dateRange);
                    }}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="用户名称" style={{ width: '100%', marginBottom: 12 }}>
                  <Input
                    allowClear
                    placeholder="请输入用户名称"
                    value={query.userName}
                    onChange={(event) => setQuery((prev) => ({ ...prev, userName: event.target.value }))}
                    onPressEnter={() => {
                      const next = { ...query, pageNum: 1 };
                      setQuery(next);
                      loadList(next, dateRange);
                    }}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="状态" style={{ width: '100%', marginBottom: 12 }}>
                  <Select
                    allowClear
                    style={{ width: '100%' }}
                    placeholder="登录状态"
                    value={query.status || undefined}
                    options={dict.sys_common_status.map((item) => ({ label: item.label, value: item.value }))}
                    onChange={(value) => setQuery((prev) => ({ ...prev, status: value || '' }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="登录时间" style={{ width: '100%', marginBottom: 12 }}>
                  <DateRangePicker value={dateRange} onChange={setDateRange} />
                </Form.Item>
              </Col>
              <Col xs={24}>
                <Form.Item style={{ marginBottom: 0 }}>
                  <Space>
                    <Button
                      type="primary"
                      icon={<SearchOutlined />}
                      onClick={() => {
                        const next = { ...query, pageNum: 1 };
                        setQuery(next);
                        loadList(next, dateRange);
                      }}
                    >
                      搜索
                    </Button>
                    <Button
                      icon={<ReloadOutlined />}
                      onClick={() => {
                        setQuery(initialQuery);
                        setDateRange(null);
                        loadList(initialQuery, null);
                      }}
                    >
                      重置
                    </Button>
                  </Space>
                </Form.Item>
              </Col>
            </Row>
          </Form>
        </Card>
      )}

      <Card>
        <div className="table-toolbar">
          <Space wrap className="toolbar-buttons">
            {auth.hasPermiOr(['monitor:loginInfo:remove']) && (
              <Button className="btn-plain-danger" icon={<DeleteOutlined />} onClick={handleDelete} disabled={selectedIds.length === 0}>
                删除
              </Button>
            )}
            {auth.hasPermiOr(['monitor:loginInfo:remove']) && (
              <Button
                className="btn-plain-danger"
                icon={<DeleteOutlined />}
                onClick={async () => {
                  const confirmed = await modal.confirm('是否确认清空所有登录日志数据项？');
                  if (!confirmed) {
                    return;
                  }
                  await cleanLoginInfo();
                  modal.msgSuccess('清空成功');
                  loadList(query, dateRange);
                }}
              >
                清空
              </Button>
            )}
            {auth.hasPermiOr(['monitor:loginInfo:unlock']) && (
              <Button className="btn-plain-primary" icon={<UnlockOutlined />} onClick={handleUnlock} disabled={selected.length !== 1}>
                解锁
              </Button>
            )}
            {auth.hasPermiOr(['monitor:loginInfo:export']) && (
              <Button
                className="btn-plain-warning"
                icon={<DownloadOutlined />}
                onClick={() => download('/monitor/loginInfo/export', addDateRange(query, dateRange), `loginInfo_${Date.now()}.xlsx`)}
              >
                导出
              </Button>
            )}
          </Space>
          <div className="right-toolbar-wrap">
            <RightToolbar showSearch={showSearch} onShowSearchChange={setShowSearch} onQueryTable={() => loadList(query, dateRange)} />
          </div>
        </div>

        <Table<LoginInfoVO>
          rowKey="infoId"
          loading={loading}
          bordered
          columns={columns}
          dataSource={listData}
          pagination={false}
          onChange={(_, __, sorter) => {
            const next = { ...query, ...sortedBy(sorter) };
            setQuery(next);
            loadList(next, dateRange);
          }}
          rowSelection={{
            selectedRowKeys: selectedIds,
            columnWidth: 55,
            onChange: (_, rows) => setSelected(rows)
          }}
        />

        <Pagination
          total={total}
          page={query.pageNum}
          limit={query.pageSize}
          onPageChange={({ page, limit }) => {
            const next = { ...query, pageNum: page, pageSize: limit };
            setQuery(next);
            loadList(next, dateRange);
          }}
        />
      </Card>
    </Space>
  );
}
