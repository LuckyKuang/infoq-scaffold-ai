import { useCallback, useEffect, useState } from 'react';
import { DeleteOutlined, EditOutlined, PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { Button, Card, Col, Form, Input, Radio, Row, Select, Space, Switch, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import useDictOptions from '@/hooks/useDictOptions';
import { addOssConfig, changeOssConfigStatus, delOssConfig, getOssConfig, listOssConfig, updateOssConfig } from '@/api/system/ossConfig';
import type { OssConfigForm, OssConfigQuery, OssConfigVO } from '@/api/system/ossConfig/types';
import Pagination from '@/components/Pagination';
import RightToolbar from '@/components/RightToolbar';
import CrudModal from '@/components/CrudModal';
import modal from '@/utils/modal';
import auth from '@/utils/permission';
import { maxLength } from '@/utils/validate';

const initialQuery: OssConfigQuery = {
  pageNum: 1,
  pageSize: 10,
  configKey: '',
  bucketName: '',
  status: ''
};

/** 必填且长度至少 2 个字的表单规则，与后端字段校验一致。 */
const required = (label: string, max: number) => [
  { required: true, message: `${label}不能为空` },
  { min: 2, max, message: `${label}长度必须介于 2 和 ${max} 之间` }
];

const initialForm: OssConfigForm = {
  ossConfigId: undefined,
  configKey: '',
  accessKey: '',
  secretKey: '',
  bucketName: '',
  prefix: '',
  endpoint: '',
  domain: '',
  isHttps: 'N',
  accessPolicy: '1',
  region: '',
  remark: ''
};

export default function OssConfigPage() {
  const [query, setQuery] = useState<OssConfigQuery>(initialQuery);
  const [loading, setLoading] = useState(false);
  const [showSearch, setShowSearch] = useState(true);
  const [list, setList] = useState<OssConfigVO[]>([]);
  const [total, setTotal] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Array<string | number>>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form] = Form.useForm<OssConfigForm>();
  const editingConfigId = Form.useWatch('ossConfigId', form);
  const isHttps = Form.useWatch('isHttps', form) ?? initialForm.isHttps;
  const protocolPrefix = isHttps === 'Y' ? 'https://' : 'http://';
  const dict = useDictOptions('sys_yes_no');

  const loadList = useCallback(async (nextQuery: OssConfigQuery) => {
    setLoading(true);
    try {
      const response = await listOssConfig(nextQuery);
      setList(response.rows);
      setTotal(response.total);
      setSelectedIds([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadList(initialQuery);
  }, [loadList]);

  const columns: ColumnsType<OssConfigVO> = [
    {
      title: '配置Key',
      dataIndex: 'configKey',
      align: 'center'
    },
    {
      title: '访问站点',
      dataIndex: 'endpoint',
      width: 180,
      align: 'center'
    },
    {
      title: '自定义域名',
      dataIndex: 'domain',
      width: 180,
      align: 'center'
    },
    {
      title: '桶名称',
      dataIndex: 'bucketName',
      align: 'center'
    },
    {
      title: '前缀',
      dataIndex: 'prefix',
      width: 120,
      align: 'center'
    },
    {
      title: '域',
      dataIndex: 'region',
      width: 120,
      align: 'center'
    },
    {
      title: '桶权限',
      dataIndex: 'accessPolicy',
      width: 120,
      align: 'center',
      render: (value: string) =>
        value === '0' ? <Tag color="warning">private</Tag> : value === '1' ? <Tag color="success">public</Tag> : <Tag>custom</Tag>
    },
    {
      title: '是否默认',
      dataIndex: 'status',
      width: 120,
      align: 'center',
      render: (value: string, record) => (
        <Switch
          checked={value === '0'}
          disabled={!auth.hasPermiOr(['system:ossConfig:edit'])}
          onChange={async (checked) => {
            const nextStatus = checked ? '0' : '1';
            const confirmed = await modal.confirm(`确认要${nextStatus === '0' ? '启用' : '停用'} "${record.configKey}" 配置吗？`);
            if (!confirmed) {
              return;
            }
            await changeOssConfigStatus(record.ossConfigId, nextStatus, record.configKey);
            modal.msgSuccess('状态修改成功');
            loadList(query);
          }}
        />
      )
    },
    {
      title: '操作',
      key: 'action',
      width: 160,
      align: 'center',
      render: (_, record) => (
        <Space size={4}>
          {auth.hasPermiOr(['system:ossConfig:edit']) && (
            <Tooltip title="修改">
              <Button type="link" icon={<EditOutlined />} onClick={() => handleEdit(record.ossConfigId)} />
            </Tooltip>
          )}
          {auth.hasPermiOr(['system:ossConfig:remove']) && (
            <Tooltip title="删除">
              <Button danger type="link" icon={<DeleteOutlined />} onClick={() => handleDelete(record.ossConfigId)} />
            </Tooltip>
          )}
        </Space>
      )
    }
  ];

  const handleEdit = async (ossConfigId: string | number) => {
    const response = await getOssConfig(ossConfigId);
    form.resetFields();
    form.setFieldsValue(response.data);
    setDialogOpen(true);
  };

  const handleDelete = async (target: string | number | Array<string | number>) => {
    const confirmed = await modal.confirm(`是否确认删除OSS配置编号为 "${target}" 的数据项？`);
    if (!confirmed) {
      return;
    }
    await delOssConfig(target);
    modal.msgSuccess('删除成功');
    loadList(query);
  };

  const handleSubmit = async () => {
    const values = await form.validateFields();
    setSubmitting(true);
    try {
      if (values.ossConfigId) {
        await updateOssConfig(values);
      } else {
        await addOssConfig(values);
      }
      modal.msgSuccess('操作成功');
      setDialogOpen(false);
      loadList(query);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Space orientation="vertical" size={12} style={{ width: '100%' }}>
      {showSearch && (
        <Card>
          <Form layout="inline" className="query-form">
            <Row gutter={16} style={{ width: '100%' }}>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="配置key" style={{ width: '100%', marginBottom: 12 }}>
                  <Input
                    allowClear
                    placeholder="配置key"
                    value={query.configKey}
                    onChange={(event) => setQuery((prev) => ({ ...prev, configKey: event.target.value }))}
                    onPressEnter={() => {
                      const next = { ...query, pageNum: 1 };
                      setQuery(next);
                      loadList(next);
                    }}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="桶名称" style={{ width: '100%', marginBottom: 12 }}>
                  <Input
                    allowClear
                    placeholder="请输入桶名称"
                    value={query.bucketName}
                    onChange={(event) => setQuery((prev) => ({ ...prev, bucketName: event.target.value }))}
                    onPressEnter={() => {
                      const next = { ...query, pageNum: 1 };
                      setQuery(next);
                      loadList(next);
                    }}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="是否默认" style={{ width: '100%', marginBottom: 12 }}>
                  <Select
                    allowClear
                    style={{ width: '100%' }}
                    placeholder="请选择状态"
                    value={query.status || undefined}
                    options={[
                      { label: '是', value: '0' },
                      { label: '否', value: '1' }
                    ]}
                    onChange={(value) => setQuery((prev) => ({ ...prev, status: value || '' }))}
                  />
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
                        loadList(next);
                      }}
                    >
                      搜索
                    </Button>
                    <Button
                      icon={<ReloadOutlined />}
                      onClick={() => {
                        setQuery(initialQuery);
                        loadList(initialQuery);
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
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
          <Space wrap>
            {auth.hasPermiOr(['system:ossConfig:add']) && (
              <Button
                className="btn-plain-primary"
                icon={<PlusOutlined />}
                onClick={() => {
                  form.resetFields();
                  setDialogOpen(true);
                }}
              >
                新增
              </Button>
            )}
            {auth.hasPermiOr(['system:ossConfig:edit']) && (
              <Button
                icon={<EditOutlined />}
                style={{ color: '#67c23a', borderColor: '#b7eb8f' }}
                onClick={() => handleEdit(selectedIds[0])}
                disabled={selectedIds.length !== 1}
              >
                修改
              </Button>
            )}
            {auth.hasPermiOr(['system:ossConfig:remove']) && (
              <Button
                danger
                icon={<DeleteOutlined />}
                onClick={() => handleDelete(selectedIds)}
                disabled={selectedIds.length === 0}
                style={{ borderColor: '#ffccc7' }}
              >
                删除
              </Button>
            )}
          </Space>
          <RightToolbar showSearch={showSearch} onShowSearchChange={setShowSearch} onQueryTable={() => loadList(query)} />
        </div>

        <Table<OssConfigVO>
          rowKey="ossConfigId"
          loading={loading}
          bordered
          columns={columns}
          dataSource={list}
          pagination={false}
          rowSelection={{
            selectedRowKeys: selectedIds,
            onChange: (keys) => setSelectedIds(keys as Array<string | number>)
          }}
        />

        <Pagination
          total={total}
          page={query.pageNum}
          limit={query.pageSize}
          onPageChange={({ page, limit }) => {
            const next = { ...query, pageNum: page, pageSize: limit };
            setQuery(next);
            loadList(next);
          }}
        />
      </Card>

      <CrudModal
        width={860}
        open={dialogOpen}
        title={editingConfigId ? '修改对象存储配置' : '新增对象存储配置'}
        confirmLoading={submitting}
        onCancel={() => setDialogOpen(false)}
        onOk={handleSubmit}
      >
        <Form form={form} layout="vertical" initialValues={initialForm}>
          <Form.Item name="ossConfigId" hidden>
            <Input />
          </Form.Item>
          {/* 页面不显示扩展字段，但保存时必须带回，否则会被清空 */}
          <Form.Item name="ext1" hidden>
            <Input />
          </Form.Item>
          <Form.Item label="配置Key" name="configKey" rules={required('配置Key', 20)}>
            <Input disabled={Boolean(editingConfigId)} />
          </Form.Item>
          <Space style={{ width: '100%' }} size={16} align="start">
            <Form.Item style={{ flex: 1 }} label="访问站点" name="endpoint" rules={required('访问站点', 100)}>
              <Input prefix={protocolPrefix} />
            </Form.Item>
            <Form.Item style={{ flex: 1 }} label="自定义域名" name="domain" rules={[maxLength('自定义域名', 255)]}>
              <Input prefix={protocolPrefix} />
            </Form.Item>
          </Space>
          <Form.Item label="AccessKey" name="accessKey" rules={required('AccessKey', 100)}>
            <Input />
          </Form.Item>
          <Form.Item label="SecretKey" name="secretKey" rules={required('SecretKey', 100)}>
            <Input.Password />
          </Form.Item>
          <Space style={{ width: '100%' }} size={16} align="start">
            <Form.Item style={{ flex: 1 }} label="桶名称" name="bucketName" rules={required('桶名称', 100)}>
              <Input />
            </Form.Item>
            <Form.Item style={{ flex: 1 }} label="前缀" name="prefix" rules={[maxLength('前缀', 255)]}>
              <Input />
            </Form.Item>
          </Space>
          <Form.Item label="是否HTTPS" name="isHttps">
            <Radio.Group options={dict.sys_yes_no.map((item) => ({ label: item.label, value: item.value }))} />
          </Form.Item>
          <Form.Item label="桶权限类型" name="accessPolicy">
            <Radio.Group
              options={[
                { label: 'private', value: '0' },
                { label: 'public', value: '1' },
                { label: 'custom', value: '2' }
              ]}
            />
          </Form.Item>
          <Form.Item label="域" name="region" rules={[maxLength('域', 255)]}>
            <Input />
          </Form.Item>
          <Form.Item label="备注" name="remark" rules={[maxLength('备注', 500)]}>
            <Input.TextArea rows={4} />
          </Form.Item>
        </Form>
      </CrudModal>
    </Space>
  );
}
