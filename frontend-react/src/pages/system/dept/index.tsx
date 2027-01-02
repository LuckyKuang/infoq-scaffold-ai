import { useCallback, useEffect, useRef, useState } from 'react';
import { DeleteOutlined, EditOutlined, PlusOutlined, ReloadOutlined, SearchOutlined, SortAscendingOutlined } from '@ant-design/icons';
import { Button, Card, Col, Form, Input, InputNumber, Radio, Row, Select, Space, Table, Tooltip, TreeSelect } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import useDictOptions from '@/hooks/useDictOptions';
import { addDept, delDept, getDept, listDept, listDeptExcludeChild, updateDept } from '@/api/system/dept';
import type { DeptForm, DeptQuery, DeptVO } from '@/api/system/dept/types';
import { listUserByDeptId } from '@/api/system/user';
import type { UserVO } from '@/api/system/user/types';
import RightToolbar from '@/components/RightToolbar';
import DictTag from '@/components/DictTag';
import CrudModal from '@/components/CrudModal';
import modal from '@/utils/modal';
import auth from '@/utils/permission';
import { handleTree } from '@/utils/scaffold';
import { maxLength } from '@/utils/validate';

const initialQuery: DeptQuery = {
  pageNum: 1,
  pageSize: 10,
  deptName: '',
  deptCategory: '',
  status: undefined
};

const initialForm: DeptForm = {
  deptId: undefined,
  parentId: undefined,
  deptName: '',
  deptCategory: '',
  orderNum: 0,
  leader: undefined,
  phone: '',
  email: '',
  status: '0'
};

/** 树形下拉框的一项 */
type SelectNode = { value: string | number; title: string; children?: SelectNode[] };

const toTreeSelectData = (nodes: DeptVO[]): SelectNode[] =>
  nodes.map((node) => ({
    value: node.deptId,
    title: node.deptName,
    children: node.children?.length ? toTreeSelectData(node.children) : undefined
  }));

const collectDeptIds = (nodes: DeptVO[]): Array<string | number> =>
  nodes.flatMap((node) => (node.children?.length ? [node.deptId, ...collectDeptIds(node.children)] : []));

export default function DeptPage() {
  const [query, setQuery] = useState<DeptQuery>(initialQuery);
  const [loading, setLoading] = useState(false);
  const [showSearch, setShowSearch] = useState(true);
  const [list, setList] = useState<DeptVO[]>([]);
  const [deptOptions, setDeptOptions] = useState<DeptVO[]>([]);
  const [deptUsers, setDeptUsers] = useState<UserVO[]>([]);
  // 展开/折叠偏好只影响后续加载结果，不应触发列表重新加载，因此不放入 state
  const expandAllRef = useRef(true);
  const [expandedRowKeys, setExpandedRowKeys] = useState<Array<string | number>>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form] = Form.useForm<DeptForm>();
  const deptId = Form.useWatch('deptId', { form, preserve: true });
  const parentId = Form.useWatch('parentId', { form, preserve: true });
  // 最上级的部门没有上级；清空上级时仍然显示，提示必填
  const showParentDept = parentId !== 0;
  const dict = useDictOptions('sys_normal_disable');

  const loadList = useCallback(async (nextQuery: DeptQuery) => {
    setLoading(true);
    try {
      const response = await listDept(nextQuery);
      const treeData = handleTree<DeptVO>(response.data, 'deptId');
      setList(treeData);
      setExpandedRowKeys(expandAllRef.current ? collectDeptIds(treeData) : []);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDeptUsers = useCallback(async (deptId?: string | number) => {
    setDeptUsers(deptId ? (await listUserByDeptId(deptId)).data : []);
  }, []);

  useEffect(() => {
    loadList(initialQuery);
  }, [loadList]);

  const columns: ColumnsType<DeptVO> = [
    {
      title: '部门名称',
      dataIndex: 'deptName',
      width: 260
    },
    {
      title: '类别编码',
      dataIndex: 'deptCategory',
      width: 200,
      align: 'center'
    },
    {
      title: '排序',
      dataIndex: 'orderNum',
      width: 200,
      align: 'center'
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 120,
      align: 'center',
      render: (value: string) => <DictTag options={dict.sys_normal_disable} value={value} />
    },
    {
      title: '创建时间',
      dataIndex: 'createTime',
      width: 200,
      align: 'center'
    },
    {
      title: '操作',
      key: 'action',
      width: 180,
      align: 'center',
      render: (_, record) => (
        <Space size={4}>
          {auth.hasPermiOr(['system:dept:edit']) && (
            <Tooltip title="修改">
              <Button type="link" icon={<EditOutlined />} onClick={() => handleEdit(record.deptId)} />
            </Tooltip>
          )}
          {auth.hasPermiOr(['system:dept:add']) && (
            <Tooltip title="新增">
              <Button type="link" icon={<PlusOutlined />} onClick={() => handleAdd(record.deptId)} />
            </Tooltip>
          )}
          {auth.hasPermiOr(['system:dept:remove']) && (
            <Tooltip title="删除">
              <Button danger type="link" icon={<DeleteOutlined />} onClick={() => handleDelete(record.deptId, record.deptName)} />
            </Tooltip>
          )}
        </Space>
      )
    }
  ];

  const handleAdd = async (parentId?: string | number) => {
    const response = await listDept();
    setDeptOptions(handleTree<DeptVO>(response.data, 'deptId'));
    await loadDeptUsers(parentId);
    form.resetFields();
    form.setFieldValue('parentId', parentId);
    setDialogOpen(true);
  };

  const handleEdit = async (deptId: string | number) => {
    const { data: detail } = await getDept(deptId);
    const { data: others } = await listDeptExcludeChild(deptId);
    // 当前上级可能不在可管理的范围内，仍需显示名称
    const parentMissing = detail.parentId !== 0 && !others.some((item) => item.deptId === detail.parentId);
    const parent = { deptId: detail.parentId, deptName: detail.parentName } as DeptVO;
    setDeptOptions(handleTree<DeptVO>(parentMissing ? [parent, ...others] : others, 'deptId'));
    await loadDeptUsers(deptId);
    form.resetFields();
    form.setFieldsValue(detail as DeptForm);
    setDialogOpen(true);
  };

  const handleDelete = async (deptId: string | number, deptName: string) => {
    const confirmed = await modal.confirm(`是否确认删除名称为 "${deptName}" 的数据项？`);
    if (!confirmed) {
      return;
    }
    await delDept(deptId);
    modal.msgSuccess('删除成功');
    loadList(query);
  };

  const handleSubmit = async () => {
    const values = await form.validateFields();
    setSubmitting(true);
    try {
      if (values.deptId) {
        // 最上级的部门不显示上级部门，仍需一并提交
        await updateDept({ ...values, parentId });
      } else {
        await addDept(values);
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
                <Form.Item label="部门名称" style={{ width: '100%', marginBottom: 12 }}>
                  <Input
                    allowClear
                    placeholder="请输入部门名称"
                    value={query.deptName}
                    onChange={(event) => setQuery((prev) => ({ ...prev, deptName: event.target.value }))}
                    onPressEnter={() => loadList({ ...query, pageNum: 1 })}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="类别编码" style={{ width: '100%', marginBottom: 12 }}>
                  <Input
                    allowClear
                    placeholder="请输入类别编码"
                    value={query.deptCategory}
                    onChange={(event) => setQuery((prev) => ({ ...prev, deptCategory: event.target.value }))}
                    onPressEnter={() => loadList({ ...query, pageNum: 1 })}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="状态" style={{ width: '100%', marginBottom: 12 }}>
                  <Select
                    allowClear
                    style={{ width: '100%' }}
                    placeholder="部门状态"
                    value={query.status}
                    options={dict.sys_normal_disable.map((item) => ({ label: item.label, value: item.value }))}
                    onChange={(value) => setQuery((prev) => ({ ...prev, status: value as number | undefined }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24}>
                <Form.Item style={{ marginBottom: 0 }}>
                  <Space>
                    <Button type="primary" icon={<SearchOutlined />} onClick={() => loadList({ ...query, pageNum: 1 })}>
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
            {auth.hasPermiOr(['system:dept:add']) && (
              <Button className="btn-plain-primary" icon={<PlusOutlined />} onClick={() => handleAdd()}>
                新增
              </Button>
            )}
            <Button
              icon={<SortAscendingOutlined />}
              onClick={() => {
                const nextExpand = !expandAllRef.current;
                expandAllRef.current = nextExpand;
                setExpandedRowKeys(nextExpand ? collectDeptIds(list) : []);
              }}
            >
              展开/折叠
            </Button>
          </Space>
          <div className="right-toolbar-wrap">
            <RightToolbar showSearch={showSearch} onShowSearchChange={setShowSearch} onQueryTable={() => loadList(query)} />
          </div>
        </div>
        <Table<DeptVO>
          rowKey="deptId"
          loading={loading}
          bordered
          columns={columns}
          dataSource={list}
          pagination={false}
          expandable={{
            expandedRowKeys,
            onExpandedRowsChange: (keys) => setExpandedRowKeys(keys as Array<string | number>)
          }}
        />
      </Card>

      <CrudModal
        width={600}
        open={dialogOpen}
        transitionName=""
        title={deptId ? '修改部门' : '新增部门'}
        confirmLoading={submitting}
        onCancel={() => setDialogOpen(false)}
        onOk={handleSubmit}
      >
        <Form form={form} layout="vertical" initialValues={initialForm}>
          <Form.Item name="deptId" hidden>
            <Input />
          </Form.Item>
          <Row gutter={16}>
            {showParentDept && (
              <Col span={24}>
                <Form.Item label="上级部门" name="parentId" rules={[{ required: true, message: '上级部门不能为空' }]}>
                  <TreeSelect
                    treeData={toTreeSelectData(deptOptions)}
                    placeholder="选择上级部门"
                    allowClear
                    treeDefaultExpandAll
                    onChange={(value: string | number | undefined) => {
                      // 新部门还没有用户，负责人从上级部门中选择
                      if (!deptId) loadDeptUsers(value);
                    }}
                  />
                </Form.Item>
              </Col>
            )}
            <Col span={12}>
              <Form.Item label="部门名称" name="deptName" rules={[{ required: true, message: '部门名称不能为空' }, maxLength('部门名称', 30)]}>
                <Input />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="类别编码" name="deptCategory" rules={[maxLength('类别编码', 100)]}>
                <Input />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="显示排序" name="orderNum" rules={[{ required: true, message: '显示排序不能为空' }]}>
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="负责人" name="leader">
                <Select allowClear options={deptUsers.map((item) => ({ label: item.userName, value: item.userId }))} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="联系电话" name="phone" rules={[{ pattern: /^1[3456789][0-9]\d{8}$/, message: '请输入正确的手机号码' }]}>
                <Input maxLength={11} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="邮箱" name="email" rules={[{ type: 'email', message: '请输入正确的邮箱地址' }]}>
                <Input maxLength={50} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="部门状态" name="status">
                <Radio.Group options={dict.sys_normal_disable.map((item) => ({ label: item.label, value: item.value }))} />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </CrudModal>
    </Space>
  );
}
