import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Col, Form, Input, InputNumber, Radio, Row, Select, Space, Table, Tooltip, Tree, TreeSelect } from 'antd';
import type { DataNode } from 'antd/es/tree';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, EditOutlined, PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import useDictOptions from '@/hooks/useDictOptions';
import { MenuTypeEnum } from '@/enums/MenuTypeEnum';
import { addMenu, cascadeDelMenu, delMenu, getMenu, listMenu, updateMenu } from '@/api/system/menu';
import type { MenuForm, MenuQuery, MenuVO } from '@/api/system/menu/types';
import RightToolbar from '@/components/RightToolbar';
import DictTag from '@/components/DictTag';
import SvgIcon from '@/components/SvgIcon';
import CrudModal from '@/components/CrudModal';
import modal from '@/utils/modal';
import auth from '@/utils/permission';
import { handleTree } from '@/utils/scaffold';
import { maxLength } from '@/utils/validate';

const initialQuery: MenuQuery = {
  menuName: '',
  status: ''
};

const initialForm: MenuForm = {
  menuId: undefined,
  parentId: 0,
  menuName: '',
  orderNum: 1,
  path: '',
  component: '',
  queryParam: '',
  isFrame: '1',
  isCache: '0',
  menuType: MenuTypeEnum.M,
  visible: '0',
  status: '0',
  icon: '',
  remark: '',
  perms: ''
};

/** 菜单表单的全部内容，不含详情接口返回的其他信息。 */
const formKeys = Object.keys(initialForm) as Array<keyof MenuForm>;

const isJsonObject = (text: string) => {
  try {
    return Object.prototype.toString.call(JSON.parse(text)) === '[object Object]';
  } catch {
    return false;
  }
};

const toTreeSelectData = (nodes: MenuVO[]): DataNode[] =>
  nodes.map((node) => ({
    key: String(node.menuId),
    value: node.menuId,
    title: node.menuName,
    children: node.children?.length ? toTreeSelectData(node.children) : undefined
  }));

export default function MenuPage() {
  const [query, setQuery] = useState<MenuQuery>(initialQuery);
  const [loading, setLoading] = useState(false);
  const [showSearch, setShowSearch] = useState(true);
  const [list, setList] = useState<MenuVO[]>([]);
  const [menuOptions, setMenuOptions] = useState<MenuVO[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [checkedMenuIds, setCheckedMenuIds] = useState<Array<string | number>>([]);
  const [submitting, setSubmitting] = useState(false);
  const [form] = Form.useForm<MenuForm>();
  const menuId = Form.useWatch('menuId', form);
  const menuType = Form.useWatch('menuType', form);
  const hidden = Form.useWatch('visible', { form, preserve: true }) === '1';
  const isMenu = menuType === MenuTypeEnum.C;
  const isButton = menuType === MenuTypeEnum.F;
  const dict = useDictOptions('sys_show_hide', 'sys_normal_disable');

  const loadList = useCallback(async (nextQuery: MenuQuery) => {
    setLoading(true);
    try {
      const response = await listMenu(nextQuery);
      setList(handleTree<MenuVO>(response.data, 'menuId'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadList(initialQuery);
  }, [loadList]);

  const columns: ColumnsType<MenuVO> = [
    { title: '菜单名称', dataIndex: 'menuName', width: 160, ellipsis: true },
    {
      title: '图标',
      dataIndex: 'icon',
      width: 120,
      align: 'center',
      render: (value: string) => (value && value !== '#' ? <SvgIcon iconClass={value} size={16} /> : '-')
    },
    { title: '排序', dataIndex: 'orderNum', width: 60, align: 'center' },
    { title: '权限标识', dataIndex: 'perms' },
    { title: '组件路径', dataIndex: 'component' },
    {
      title: '状态',
      dataIndex: 'status',
      width: 80,
      align: 'center',
      render: (value: string) => <DictTag options={dict.sys_normal_disable} value={value} />
    },
    { title: '创建时间', dataIndex: 'createTime', width: 160, align: 'center' },
    {
      title: '操作',
      key: 'action',
      width: 180,
      align: 'center',
      render: (_, record) => (
        <Space size={4}>
          {auth.hasPermiOr(['system:menu:edit']) && (
            <Tooltip title="修改">
              <Button type="link" icon={<EditOutlined />} onClick={() => handleEdit(record.menuId)} />
            </Tooltip>
          )}
          {auth.hasPermiOr(['system:menu:add']) && (
            <Tooltip title="新增">
              <Button type="link" icon={<PlusOutlined />} onClick={() => handleAdd(record.menuId)} />
            </Tooltip>
          )}
          {auth.hasPermiOr(['system:menu:remove']) && (
            <Tooltip title="删除">
              <Button danger type="link" icon={<DeleteOutlined />} onClick={() => handleDelete(record.menuId, record.menuName)} />
            </Tooltip>
          )}
        </Space>
      )
    }
  ];

  const loadMenuOptions = async () => {
    const response = await listMenu();
    setMenuOptions(handleTree<MenuVO>(response.data, 'menuId'));
  };

  const handleAdd = async (parentId: string | number = 0) => {
    await loadMenuOptions();
    form.resetFields();
    form.setFieldValue('parentId', parentId);
    setDialogOpen(true);
  };

  const handleEdit = async (menuId: string | number) => {
    const [{ data }] = await Promise.all([getMenu(menuId), loadMenuOptions()]);
    form.resetFields();
    form.setFieldsValue(data as MenuForm);
    setDialogOpen(true);
  };

  const openCascadeDelete = async () => {
    await loadMenuOptions();
    setCheckedMenuIds([]);
    setDeleteOpen(true);
  };

  const handleCascadeDelete = async () => {
    if (checkedMenuIds.length === 0) {
      modal.msgWarning('请选择要删除的菜单');
      return;
    }
    setSubmitting(true);
    try {
      await cascadeDelMenu(checkedMenuIds);
      modal.msgSuccess('删除成功');
      setDeleteOpen(false);
      loadList(query);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (menuId: string | number, menuName: string) => {
    const confirmed = await modal.confirm(`是否确认删除名称为 "${menuName}" 的数据项？`);
    if (!confirmed) {
      return;
    }
    await delMenu(menuId);
    modal.msgSuccess('删除成功');
    loadList(query);
  };

  const handleSubmit = async () => {
    await form.validateFields();
    // 各类型只显示自己的内容，切换类型后其余内容保持原值
    const stored = form.getFieldsValue(true) as MenuForm;
    const values = Object.fromEntries(formKeys.map((key) => [key, stored[key]])) as unknown as MenuForm;
    setSubmitting(true);
    try {
      if (values.menuId) {
        await updateMenu(values);
      } else {
        await addMenu(values);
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
                <Form.Item label="菜单名称" style={{ width: '100%', marginBottom: 12 }}>
                  <Input
                    allowClear
                    placeholder="请输入菜单名称"
                    value={query.menuName}
                    onChange={(event) => setQuery((prev) => ({ ...prev, menuName: event.target.value }))}
                    onPressEnter={() => loadList(query)}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="状态" style={{ width: '100%', marginBottom: 12 }}>
                  <Select
                    allowClear
                    style={{ width: '100%' }}
                    placeholder="菜单状态"
                    value={query.status || undefined}
                    options={dict.sys_normal_disable.map((item) => ({ label: item.label, value: item.value }))}
                    onChange={(value) => setQuery((prev) => ({ ...prev, status: value || '' }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item style={{ marginBottom: 12 }}>
                  <Space>
                    <Button type="primary" icon={<SearchOutlined />} onClick={() => loadList(query)}>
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
        <div className="table-toolbar">
          <Space wrap className="toolbar-buttons">
            {auth.hasPermiOr(['system:menu:add']) && (
              <Button className="btn-plain-primary" icon={<PlusOutlined />} onClick={() => handleAdd()}>
                新增
              </Button>
            )}
            {auth.hasPermiOr(['system:menu:remove']) && (
              <Button danger icon={<DeleteOutlined />} onClick={openCascadeDelete} style={{ borderColor: '#ffccc7' }}>
                级联删除
              </Button>
            )}
          </Space>
          <div className="right-toolbar-wrap">
            <RightToolbar showSearch={showSearch} onShowSearchChange={setShowSearch} onQueryTable={() => loadList(query)} />
          </div>
        </div>

        <Table<MenuVO> rowKey="menuId" bordered loading={loading} columns={columns} dataSource={list} pagination={false} />
      </Card>

      <CrudModal
        width={860}
        open={dialogOpen}
        title={menuId ? '修改菜单' : '新增菜单'}
        confirmLoading={submitting}
        onCancel={() => setDialogOpen(false)}
        onOk={handleSubmit}
      >
        <Form form={form} layout="vertical" initialValues={initialForm}>
          <Form.Item name="menuId" hidden>
            <Input />
          </Form.Item>
          <Form.Item label="上级菜单" name="parentId">
            <TreeSelect
              treeData={[{ key: '0', value: 0, title: '主类目', children: toTreeSelectData(menuOptions) }]}
              placeholder="选择上级菜单"
              treeDefaultExpandAll
            />
          </Form.Item>
          <Form.Item label="菜单类型" name="menuType">
            <Radio.Group
              options={[
                { label: '目录', value: 'M' },
                { label: '菜单', value: 'C' },
                { label: '按钮', value: 'F' }
              ]}
            />
          </Form.Item>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="菜单名称" name="menuName" rules={[{ required: true, message: '菜单名称不能为空' }, maxLength('菜单名称', 50)]}>
                <Input />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="显示排序" name="orderNum" rules={[{ required: true, message: '菜单顺序不能为空' }]}>
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            {!isButton && (
              <Col span={12}>
                <Form.Item label="是否外链" name="isFrame">
                  <Radio.Group
                    options={[
                      { label: '是', value: '0' },
                      { label: '否', value: '1' }
                    ]}
                  />
                </Form.Item>
              </Col>
            )}
            {!isButton && (
              <Col span={12}>
                <Form.Item label="路由地址" name="path" rules={[{ required: true, message: '路由地址不能为空' }, maxLength('路由地址', 200)]}>
                  <Input />
                </Form.Item>
              </Col>
            )}
            {isMenu && (
              <Col span={12}>
                <Form.Item label="组件路径" name="component" rules={[maxLength('组件路径', 255)]}>
                  <Input />
                </Form.Item>
              </Col>
            )}
            {(isMenu || isButton) && (
              <Col span={12}>
                <Form.Item label="权限字符" name="perms">
                  <Input maxLength={100} />
                </Form.Item>
              </Col>
            )}
            {isMenu && (
              <Col span={12}>
                <Form.Item
                  label="路由参数"
                  name="queryParam"
                  rules={[
                    {
                      validator: async (_, value?: string) => {
                        if (value && !isJsonObject(value)) throw new Error('路由参数必须是 JSON 对象，如 {"id": 1}');
                      }
                    }
                  ]}
                >
                  <Input maxLength={255} />
                </Form.Item>
              </Col>
            )}
            {isMenu && (
              <Col span={12}>
                <Form.Item label="是否缓存" name="isCache">
                  <Radio.Group
                    options={[
                      { label: '缓存', value: '0' },
                      { label: '不缓存', value: '1' }
                    ]}
                  />
                </Form.Item>
              </Col>
            )}
            {!isButton && (
              <Col span={12}>
                <Form.Item label="显示状态" name="visible">
                  <Radio.Group options={dict.sys_show_hide.map((item) => ({ label: item.label, value: item.value }))} />
                </Form.Item>
              </Col>
            )}
            <Col span={12}>
              <Form.Item label="菜单状态" name="status">
                <Radio.Group options={dict.sys_normal_disable.map((item) => ({ label: item.label, value: item.value }))} />
              </Form.Item>
            </Col>
            {!isButton && (
              <Col span={12}>
                <Form.Item label="图标" name="icon">
                  <Input maxLength={100} />
                </Form.Item>
              </Col>
            )}
            {hidden && !isButton && (
              <Col span={12}>
                <Form.Item label="激活路由" name="remark" rules={[maxLength('激活路由', 500)]}>
                  <Input />
                </Form.Item>
              </Col>
            )}
          </Row>
        </Form>
      </CrudModal>

      <CrudModal open={deleteOpen} title="级联删除菜单" onCancel={() => setDeleteOpen(false)} confirmLoading={submitting} onOk={handleCascadeDelete}>
        <Tree
          checkable
          defaultExpandAll
          treeData={toTreeSelectData(menuOptions)}
          checkedKeys={checkedMenuIds.map(String)}
          onCheck={(keys) => setCheckedMenuIds(keys as Array<string | number>)}
        />
      </CrudModal>
    </Space>
  );
}
