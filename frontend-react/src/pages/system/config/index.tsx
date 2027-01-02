import type { ChangeEvent } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DeleteOutlined, EditOutlined, PlusOutlined, ReloadOutlined, SaveOutlined, SettingOutlined } from '@ant-design/icons';
import { Button, Card, Drawer, Empty, Form, Input, InputNumber, Select, Space, Spin, Switch, Table, Tabs, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  addConfig,
  delConfig,
  getConfigPanel,
  refreshCache,
  reorderConfig,
  resetConfigByKey,
  updateConfig,
  updateConfigByKey
} from '@/api/system/config';
import type { ConfigForm, ConfigPanel, ConfigPanelGroup, ConfigPanelItem, ConfigReorderForm } from '@/api/system/config/types';
import Pagination from '@/components/Pagination';
import modal from '@/utils/modal';
import auth from '@/utils/permission';
import { download } from '@/utils/request';
import { maxLength } from '@/utils/validate';
import { useUserStore } from '@/store/modules/user';
import './index.css';

const { Text, Title } = Typography;

const supportedValueTypes = [
  { label: '开关', value: 'switch' },
  { label: '下拉选择', value: 'select' },
  { label: '文本', value: 'text' },
  { label: '密码', value: 'password' }
];

const initialPanel: ConfigPanel = { groups: [] };

const initialForm: ConfigForm = {
  configId: undefined,
  configName: '',
  configKey: '',
  configValue: '',
  valueType: 'text',
  defaultValue: null,
  groupKey: 'advanced',
  displayOrder: 0,
  optionsJson: null,
  uiPropsJson: null,
  configType: 'N',
  remark: ''
};

const getAllItems = (panel: ConfigPanel) => panel.groups.flatMap((group) => group.items);
const maskValue = (value?: string | null) => (value ? '•'.repeat(Math.min(Math.max(value.length, 6), 12)) : '未设置');
const hasDefaultValue = (item: ConfigPanelItem) => item.defaultValue !== null && item.defaultValue !== undefined;
const formatDefaultValue = (item: ConfigPanelItem) => {
  if (!hasDefaultValue(item)) {
    return '无默认值';
  }
  return item.valueType === 'password' ? maskValue(item.defaultValue) : item.defaultValue || '空字符串';
};
const defaultPageSize = 5;

export default function ConfigPage() {
  const [panel, setPanel] = useState<ConfigPanel>(initialPanel);
  const [loading, setLoading] = useState(false);
  const [activeGroupKey, setActiveGroupKey] = useState('all');
  const [savingKeys, setSavingKeys] = useState<Record<string, boolean>>({});
  /** 正在编辑的文本，没有记录表示不在编辑。 */
  const [editingValues, setEditingValues] = useState<Record<string, string | undefined>>({});
  const [listPagination, setListPagination] = useState({ page: 1, limit: defaultPageSize });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [orderRows, setOrderRows] = useState<ConfigReorderForm[]>([]);
  const [form] = Form.useForm<ConfigForm>();
  const roles = useUserStore((state) => state.roles);
  const isSuperAdmin = roles.includes('superadmin');
  const canEdit = auth.hasPermiOr(['system:config:edit']);
  const watchedValueType = Form.useWatch('valueType', form);
  const groupOptions = useMemo(() => panel.groups.map((group) => ({ label: group.groupName, value: group.groupKey })), [panel.groups]);

  const loadPanel = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await getConfigPanel();
      if (!Array.isArray(data?.groups)) {
        modal.msgError('配置面板响应 data.groups 必须是数组');
        return;
      }
      setPanel(data);
      setOrderRows(getAllItems(data).map(({ configId, groupKey, displayOrder }) => ({ configId, groupKey, displayOrder })));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPanel();
  }, [loadPanel]);

  const filteredGroups = useMemo(
    () => panel.groups.filter((group) => activeGroupKey === 'all' || group.groupKey === activeGroupKey),
    [activeGroupKey, panel.groups]
  );

  const filteredItemTotal = useMemo(() => filteredGroups.reduce((total, group) => total + group.items.length, 0), [filteredGroups]);

  const pagedGroups = useMemo(() => {
    const start = (listPagination.page - 1) * listPagination.limit;
    const visible = new Set(getAllItems({ groups: filteredGroups }).slice(start, start + listPagination.limit));
    return filteredGroups
      .map((group) => ({ ...group, items: group.items.filter((item) => visible.has(item)) }))
      .filter((group) => group.items.length > 0);
  }, [filteredGroups, listPagination.limit, listPagination.page]);

  const selectGroup = (groupKey: string) => {
    setActiveGroupKey(groupKey);
    setListPagination((prev) => ({ ...prev, page: 1 }));
  };

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeGroupKey, listPagination.limit, listPagination.page]);

  /** 保存期间禁用该配置项；成功后重新加载面板，失败时保持原值。 */
  const saveItem = async (item: ConfigPanelItem, save: () => Promise<unknown>, message: string) => {
    setSavingKeys((prev) => ({ ...prev, [item.configKey]: true }));
    try {
      await save();
      modal.msgSuccess(message);
      await loadPanel();
    } finally {
      setSavingKeys((prev) => ({ ...prev, [item.configKey]: false }));
    }
  };

  const saveItemValue = (item: ConfigPanelItem, value: string | boolean) =>
    saveItem(item, () => updateConfigByKey(item.configKey, value), '保存成功');

  const restoreDefault = (item: ConfigPanelItem) => saveItem(item, () => resetConfigByKey(item.configKey), '已恢复默认');

  const setEditingValue = (item: ConfigPanelItem, value?: string) => setEditingValues((prev) => ({ ...prev, [item.configKey]: value }));

  const submitTextEdit = async (item: ConfigPanelItem) => {
    await saveItemValue(item, editingValues[item.configKey]!);
    setEditingValue(item);
  };

  const openAddDrawer = () => {
    form.resetFields();
    setDrawerOpen(true);
  };

  const openEditDrawer = (item: ConfigPanelItem) => {
    form.resetFields();
    form.setFieldsValue({
      configId: item.configId,
      configName: item.configName,
      configKey: item.configKey,
      configValue: item.configValue,
      valueType: item.valueType,
      defaultValue: item.defaultValue,
      groupKey: item.groupKey,
      displayOrder: item.displayOrder,
      optionsJson: item.options ? JSON.stringify(item.options) : null,
      uiPropsJson: item.uiProps && Object.keys(item.uiProps).length > 0 ? JSON.stringify(item.uiProps) : null,
      configType: item.configType,
      remark: item.remark || ''
    });
    setDrawerOpen(true);
  };

  const submitDefinition = async () => {
    const values = await form.validateFields();
    setSubmitting(true);
    try {
      if (values.configId) {
        await updateConfig(values);
      } else {
        await addConfig(values);
      }
      modal.msgSuccess('配置定义已保存');
      form.resetFields();
      await loadPanel();
    } finally {
      setSubmitting(false);
    }
  };

  const deleteDefinition = async (item: ConfigPanelItem) => {
    const confirmed = await modal.confirm(`是否确认删除参数键名为 "${item.configKey}" 的配置定义？`);
    if (!confirmed) {
      return;
    }
    await delConfig(item.configId);
    modal.msgSuccess('删除成功');
    await loadPanel();
  };

  const saveOrder = async () => {
    setSubmitting(true);
    try {
      await reorderConfig(orderRows);
      modal.msgSuccess('显示顺序已保存');
      await loadPanel();
    } finally {
      setSubmitting(false);
    }
  };

  const renderValueControl = (item: ConfigPanelItem) => {
    const saving = savingKeys[item.configKey];
    const disabled = !canEdit || !item.editable || saving;
    if (item.valueType === 'switch') {
      return (
        <Switch
          aria-label={item.configName}
          checked={item.configValue === 'true'}
          disabled={disabled}
          loading={saving}
          checkedChildren="开启"
          unCheckedChildren="关闭"
          onChange={(checked) => saveItemValue(item, checked)}
        />
      );
    }
    if (item.valueType === 'select') {
      return (
        <Select
          value={item.configValue}
          disabled={disabled}
          loading={saving}
          style={{ minWidth: 190 }}
          options={item.options!}
          onChange={(value) => saveItemValue(item, value)}
        />
      );
    }
    if (item.valueType === 'text' || item.valueType === 'password') {
      const editingValue = editingValues[item.configKey];
      if (editingValue !== undefined) {
        const inputProps = {
          value: editingValue,
          onChange: (event: ChangeEvent<HTMLInputElement>) => setEditingValue(item, event.target.value),
          onPressEnter: () => submitTextEdit(item),
          disabled: saving
        };
        return (
          <Space wrap className="config-edit-row">
            {item.valueType === 'password' ? <Input.Password {...inputProps} /> : <Input {...inputProps} />}
            <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={() => submitTextEdit(item)}>
              保存
            </Button>
            <Button onClick={() => setEditingValue(item)}>取消</Button>
          </Space>
        );
      }
      return (
        <Space wrap className="config-edit-row">
          <Text code>{item.valueType === 'password' ? maskValue(item.configValue) : item.configValue || '未设置'}</Text>
          {canEdit && (
            <Button icon={<EditOutlined />} disabled={!item.editable} onClick={() => setEditingValue(item, item.configValue || '')}>
              编辑
            </Button>
          )}
        </Space>
      );
    }
    return <Tag color="default">{item.valueType} 类型暂不支持面板编辑</Tag>;
  };

  const renderConfigCard = (item: ConfigPanelItem) => (
    <Card key={item.configKey} className="config-center-card config-setting-row" size="small">
      <div className={`config-card-main ${editingValues[item.configKey] === undefined ? '' : 'config-card-main-editing'}`}>
        <div className="config-card-copy">
          <Space size={8} wrap className="config-card-heading">
            <Text strong>{item.configName}</Text>
            <Tag color={item.configType === 'Y' ? 'blue' : 'default'}>{item.configType === 'Y' ? '系统内置' : '用户自定义'}</Tag>
            <Tag>{item.valueType}</Tag>
          </Space>
          <div className="config-card-key">{item.configKey}</div>
          {item.remark && <div className="config-card-desc">{item.remark}</div>}
          {!item.editable && <div className="config-card-warning">{item.editableReason}</div>}
        </div>
        <div className="config-card-control">{renderValueControl(item)}</div>
      </div>
      <div className="config-card-footer">
        <Text type="secondary">
          默认值：
          {formatDefaultValue(item)}
        </Text>
        <Space className="config-card-actions" wrap>
          {isSuperAdmin && (
            <>
              <Button type="link" size="small" icon={<SettingOutlined />} onClick={() => openEditDrawer(item)}>
                定义
              </Button>
              <Button
                danger
                type="link"
                size="small"
                icon={<DeleteOutlined />}
                disabled={item.configType === 'Y'}
                onClick={() => deleteDefinition(item)}
              >
                删除
              </Button>
            </>
          )}
          {canEdit && (
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={savingKeys[item.configKey]}
              disabled={!item.editable || !hasDefaultValue(item)}
              onClick={() => restoreDefault(item)}
            >
              恢复默认
            </Button>
          )}
        </Space>
      </div>
    </Card>
  );

  const orderColumns: ColumnsType<ConfigReorderForm> = [
    {
      title: '配置项',
      dataIndex: 'configId',
      render: (value) => getAllItems(panel).find((item) => item.configId === value)!.configName
    },
    {
      title: '分组',
      dataIndex: 'groupKey',
      width: 150,
      render: (value, row) => (
        <Select
          value={value}
          options={groupOptions}
          style={{ width: '100%' }}
          onChange={(nextGroupKey) =>
            setOrderRows((prev) => prev.map((item) => (item.configId === row.configId ? { ...item, groupKey: nextGroupKey } : item)))
          }
        />
      )
    },
    {
      title: '显示顺序',
      dataIndex: 'displayOrder',
      width: 130,
      render: (value, row) => (
        <InputNumber
          value={value}
          min={0}
          precision={0}
          onChange={(nextOrder) =>
            setOrderRows((prev) => prev.map((item) => (item.configId === row.configId ? { ...item, displayOrder: Number(nextOrder ?? 0) } : item)))
          }
        />
      )
    }
  ];

  return (
    <div className="config-center-page">
      <Card className="config-center-hero">
        <div className="config-hero-content">
          <div>
            <Title level={5} className="config-title">
              参数设置
            </Title>
            <Text type="secondary" className="config-subtitle">
              按类型直接修改配置，恢复默认由后端读取 default_value 执行。
            </Text>
          </div>
          <Space wrap className="config-hero-actions">
            {auth.hasPermiOr(['system:config:remove']) && (
              <Button
                onClick={async () => {
                  await refreshCache();
                  modal.msgSuccess('刷新缓存成功');
                }}
              >
                刷新缓存
              </Button>
            )}
            {auth.hasPermiOr(['system:config:export']) && (
              <Button onClick={() => download('/system/config/export', {}, `config_${Date.now()}.xlsx`)}>导出</Button>
            )}
            {isSuperAdmin && (
              <Button type="primary" icon={<PlusOutlined />} onClick={openAddDrawer}>
                管理配置定义
              </Button>
            )}
          </Space>
        </div>
      </Card>

      <div className="config-center-layout">
        <Card className="config-group-nav" size="small">
          <Button block type={activeGroupKey === 'all' ? 'primary' : 'text'} onClick={() => selectGroup('all')}>
            全部配置
          </Button>
          {panel.groups.map((group) => (
            <Button
              key={group.groupKey}
              block
              type={activeGroupKey === group.groupKey ? 'primary' : 'text'}
              onClick={() => selectGroup(group.groupKey)}
            >
              {group.groupName} ({group.items.length})
            </Button>
          ))}
        </Card>

        <div className="config-mobile-group">
          <Select
            value={activeGroupKey}
            style={{ width: '100%' }}
            options={[{ label: '全部配置', value: 'all' }, ...groupOptions]}
            onChange={selectGroup}
          />
        </div>

        <div className="config-list-panel">
          <Spin spinning={loading} classNames={{ root: 'config-list-spin' }}>
            <div className="config-list-scroll">
              <div className="config-group-list">
                {filteredItemTotal === 0 ? (
                  <Card>
                    <Empty description="没有匹配的配置项" />
                  </Card>
                ) : (
                  pagedGroups.map((group: ConfigPanelGroup) => (
                    <section key={group.groupKey} className="config-group-section">
                      <div className="config-section-title">
                        <Text strong className="config-section-heading">
                          {group.groupName}
                        </Text>
                        <Text type="secondary">{group.items.length} 项配置</Text>
                      </div>
                      <div className="config-card-list">{group.items.map(renderConfigCard)}</div>
                    </section>
                  ))
                )}
              </div>
            </div>
          </Spin>
          <div className="config-list-pagination">
            {filteredItemTotal > 0 && (
              <Pagination total={filteredItemTotal} page={listPagination.page} limit={listPagination.limit} onPageChange={setListPagination} />
            )}
          </div>
        </div>
      </div>

      <Drawer size="large" open={drawerOpen} title="配置定义管理" onClose={() => setDrawerOpen(false)} destroyOnHidden>
        <Tabs
          items={[
            {
              key: 'definition',
              label: '新增 / 编辑',
              children: (
                <Form form={form} layout="vertical" initialValues={initialForm}>
                  <Form.Item label="参数主键" name="configId" hidden>
                    <Input />
                  </Form.Item>
                  <Form.Item label="参数名称" name="configName" rules={[{ required: true, message: '参数名称不能为空' }, maxLength('参数名称', 100)]}>
                    <Input placeholder="例如：账号自助-是否开启用户注册功能" />
                  </Form.Item>
                  <Form.Item label="参数键名" name="configKey" rules={[{ required: true, message: '参数键名不能为空' }, maxLength('参数键名', 100)]}>
                    <Input placeholder="例如：sys.account.registerUser" />
                  </Form.Item>
                  <Form.Item label="参数类型" name="valueType" rules={[{ required: true, message: '参数类型不能为空' }]}>
                    <Select options={supportedValueTypes} />
                  </Form.Item>
                  <Form.Item label="当前值" name="configValue" rules={[{ required: true, message: '参数键值不能为空' }, maxLength('参数键值', 500)]}>
                    {watchedValueType === 'switch' ? (
                      <Select
                        options={[
                          { label: '开启 true', value: 'true' },
                          { label: '关闭 false', value: 'false' }
                        ]}
                      />
                    ) : watchedValueType === 'password' ? (
                      <Input.Password />
                    ) : (
                      <Input />
                    )}
                  </Form.Item>
                  <Form.Item label="默认值" name="defaultValue" tooltip="留空提交时表示无默认值；空字符串默认值后续由高级模式处理。">
                    {watchedValueType === 'switch' ? (
                      <Select
                        allowClear
                        options={[
                          { label: '开启 true', value: 'true' },
                          { label: '关闭 false', value: 'false' }
                        ]}
                      />
                    ) : (
                      <Input />
                    )}
                  </Form.Item>
                  <Form.Item label="分组" name="groupKey" rules={[{ required: true, message: '分组不能为空' }]}>
                    <Select options={groupOptions} />
                  </Form.Item>
                  <Form.Item label="显示顺序" name="displayOrder">
                    <InputNumber min={0} precision={0} style={{ width: '100%' }} />
                  </Form.Item>
                  {watchedValueType === 'select' && (
                    <Form.Item label="下拉选项 JSON" name="optionsJson" rules={[{ required: true, message: '下拉类型必须配置选项' }]}>
                      <Input.TextArea rows={4} placeholder='[{"label":"浅色主题","value":"theme-light"}]' />
                    </Form.Item>
                  )}
                  <Form.Item label="UI 属性 JSON" name="uiPropsJson">
                    <Input.TextArea rows={3} placeholder='例如：{"placeholder":"请输入"}' />
                  </Form.Item>
                  <Form.Item label="系统内置" name="configType">
                    <Select
                      options={[
                        { label: '是', value: 'Y' },
                        { label: '否', value: 'N' }
                      ]}
                    />
                  </Form.Item>
                  <Form.Item label="备注" name="remark" rules={[maxLength('备注', 500)]}>
                    <Input.TextArea rows={3} />
                  </Form.Item>
                  <Space>
                    <Button type="primary" loading={submitting} onClick={submitDefinition}>
                      保存定义
                    </Button>
                    <Button onClick={() => form.resetFields()}>清空表单</Button>
                  </Space>
                </Form>
              )
            },
            {
              key: 'order',
              label: '显示顺序',
              children: (
                <Space orientation="vertical" style={{ width: '100%' }} size={12}>
                  <Table rowKey="configId" size="small" pagination={false} columns={orderColumns} dataSource={orderRows} />
                  <Button type="primary" loading={submitting} onClick={saveOrder}>
                    保存显示顺序
                  </Button>
                </Space>
              )
            }
          ]}
        />
      </Drawer>
    </div>
  );
}
