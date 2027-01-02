import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MenuProps } from 'antd';
import {
  Button,
  Card,
  Checkbox,
  Col,
  Dropdown,
  Form,
  Input,
  Radio,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tooltip,
  Tree,
  TreeSelect,
  Upload
} from 'antd';
import type { DataNode } from 'antd/es/tree';
import type { ColumnsType } from 'antd/es/table';
import type { UploadFile } from 'antd/es/upload/interface';
import {
  CheckCircleOutlined,
  DeleteOutlined,
  DownloadOutlined,
  DownOutlined,
  EditOutlined,
  InboxOutlined,
  KeyOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  UploadOutlined
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import useDictOptions from '@/hooks/useDictOptions';
import { optionselect as getPostOptions } from '@/api/system/post';
import { getConfigKey } from '@/api/system/config';
import type { RoleVO } from '@/api/system/role/types';
import { addUser, changeUserStatus, delUser, deptTreeSelect, getUser, listUser, resetUserPwd, updateUser } from '@/api/system/user';
import { assertUserDetailData } from '@/api/system/user/guards';
import type { UserForm, UserQuery, UserVO } from '@/api/system/user/types';
import type { DeptTreeVO } from '@/api/system/dept/types';
import type { PostVO } from '@/api/system/post/types';
import DateRangePicker, { type DateRange } from '@/components/DateRangePicker';
import Pagination from '@/components/Pagination';
import RightToolbar, { type ToolbarColumn } from '@/components/RightToolbar';
import CrudModal from '@/components/CrudModal';
import modal from '@/utils/modal';
import { useUserStore } from '@/store/modules/user';
import auth from '@/utils/permission';
import { addDateRange } from '@/utils/scaffold';
import request, { download } from '@/utils/request';
import { maxLength, newPasswordRules } from '@/utils/validate';

const initialQuery: UserQuery = {
  pageNum: 1,
  pageSize: 10,
  userName: '',
  nickName: '',
  phonenumber: '',
  status: '',
  deptId: '',
  roleId: ''
};

const initialForm: UserForm = {
  userId: undefined,
  deptId: undefined,
  userName: '',
  nickName: '',
  password: '',
  phonenumber: '',
  email: '',
  sex: '0',
  status: '0',
  remark: '',
  postIds: [],
  roleIds: []
};

const toTreeData = (nodes: DeptTreeVO[]): DataNode[] =>
  nodes.map((node) => ({
    key: String(node.id),
    title: node.label,
    children: node.children?.length ? toTreeData(node.children) : undefined
  }));

/** 树形下拉框的一项 */
type SelectNode = { value: string | number; title: string; children?: SelectNode[] };

const toTreeSelectData = (nodes: DeptTreeVO[]): SelectNode[] =>
  nodes.map((node) => ({
    value: node.id,
    title: node.label,
    children: node.children?.length ? toTreeSelectData(node.children) : undefined
  }));

const filterDeptTree = (nodes: DeptTreeVO[], keyword: string): DeptTreeVO[] => {
  const normalizedKeyword = keyword.trim();
  if (!normalizedKeyword) {
    return nodes;
  }

  return nodes.reduce<DeptTreeVO[]>((result, node) => {
    const matchedChildren = node.children ? filterDeptTree(node.children, normalizedKeyword) : [];
    if (node.label.includes(normalizedKeyword) || matchedChildren.length > 0) {
      result.push({
        ...node,
        children: matchedChildren
      });
    }
    return result;
  }, []);
};

const filterDisabledDeptTree = (nodes: DeptTreeVO[]): DeptTreeVO[] =>
  nodes.reduce<DeptTreeVO[]>((result, node) => {
    if (node.disabled) {
      return result;
    }

    result.push({
      ...node,
      children: node.children?.length ? filterDisabledDeptTree(node.children) : undefined
    });

    return result;
  }, []);

const collectDeptKeys = (nodes: DeptTreeVO[]): string[] =>
  nodes.flatMap((node) => [String(node.id), ...(node.children ? collectDeptKeys(node.children) : [])]);

type UserTableColumn = ColumnsType<UserVO>[number] & {
  hidden?: boolean;
};

export default function UserPage() {
  const navigate = useNavigate();
  const [query, setQuery] = useState<UserQuery>(initialQuery);
  const [dateRange, setDateRange] = useState<DateRange>(null);
  const [loading, setLoading] = useState(false);
  const [showSearch, setShowSearch] = useState(true);
  const [deptName, setDeptName] = useState('');
  const [list, setList] = useState<UserVO[]>([]);
  const [total, setTotal] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Array<string | number>>([]);
  const [deptTree, setDeptTree] = useState<DeptTreeVO[]>([]);
  const [roleOptions, setRoleOptions] = useState<RoleVO[]>([]);
  const [postOptions, setPostOptions] = useState<PostVO[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pwdDialogOpen, setPwdDialogOpen] = useState(false);
  const [pwdSubmitting, setPwdSubmitting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [activeUser, setActiveUser] = useState<UserVO>();
  const [importOpen, setImportOpen] = useState(false);
  const [importSubmitting, setImportSubmitting] = useState(false);
  const [importUpdateSupport, setImportUpdateSupport] = useState(false);
  const [importFileList, setImportFileList] = useState<UploadFile[]>([]);
  const [expandedDeptKeys, setExpandedDeptKeys] = useState<string[]>([]);
  const [columns, setColumns] = useState<ToolbarColumn[]>([
    { key: 'userId', label: '用户编号', visible: false },
    { key: 'userName', label: '用户名称', visible: true },
    { key: 'nickName', label: '用户昵称', visible: true },
    { key: 'deptName', label: '部门', visible: true },
    { key: 'phonenumber', label: '手机号码', visible: true },
    { key: 'status', label: '状态', visible: true },
    { key: 'createTime', label: '创建时间', visible: true }
  ]);
  const [form] = Form.useForm<UserForm>();
  const [pwdForm] = Form.useForm<{ password: string }>();
  const editingUserId = Form.useWatch('userId', form);
  const currentUserId = useUserStore((state) => state.userId);
  const isSelf = editingUserId !== undefined && String(editingUserId) === String(currentUserId);
  const dict = useDictOptions('sys_normal_disable', 'sys_user_sex');
  const filteredDeptTree = useMemo(() => filterDeptTree(deptTree, deptName), [deptName, deptTree]);
  const enabledDeptTree = useMemo(() => filterDisabledDeptTree(deptTree), [deptTree]);

  const visibleColumnKeys = useMemo(() => new Set(columns.filter((item) => item.visible).map((item) => item.key)), [columns]);

  const loadDeptTree = useCallback(async () => {
    const response = await deptTreeSelect();
    setDeptTree(response.data);
  }, []);

  const loadList = useCallback(async (nextQuery: UserQuery, nextRange: DateRange) => {
    setLoading(true);
    try {
      const response = await listUser(addDateRange(nextQuery, nextRange));
      setList(response.rows);
      setTotal(response.total);
      setSelectedIds([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDeptTree();
    loadList(initialQuery, null);
  }, [loadDeptTree, loadList]);

  useEffect(() => {
    setExpandedDeptKeys(collectDeptKeys(filteredDeptTree));
  }, [filteredDeptTree]);

  const moreActions: MenuProps['items'] = [
    {
      key: 'template',
      icon: <DownloadOutlined />,
      label: '下载模板'
    },
    ...(auth.hasPermiOr(['system:user:import'])
      ? [
          {
            key: 'import',
            icon: <UploadOutlined />,
            label: '导入数据'
          }
        ]
      : []),
    ...(auth.hasPermiOr(['system:user:export'])
      ? [
          {
            key: 'export',
            icon: <DownloadOutlined />,
            label: '导出数据'
          }
        ]
      : [])
  ];

  const handleEdit = useCallback(
    async (userId: string | number) => {
      const response = await getUser(userId);
      const data = assertUserDetailData(response.data);
      // 用户已有的角色可能不在当前可分配的范围内，仍需显示名称
      setRoleOptions([...new Map([...data.roles, ...data.user.roles].map((role) => [role.roleId, role])).values()]);
      setPostOptions(data.posts);
      form.resetFields();
      form.setFieldsValue({
        userId: String(data.user.userId),
        deptId: data.user.deptId,
        userName: data.user.userName,
        nickName: data.user.nickName,
        phonenumber: data.user.phonenumber,
        email: data.user.email,
        sex: data.user.sex,
        status: data.user.status,
        remark: data.user.remark,
        roleIds: data.roleIds,
        postIds: data.postIds
      });
      setDialogOpen(true);
    },
    [form]
  );

  const handleDelete = useCallback(
    async (userId?: string | number) => {
      const target = userId || selectedIds;
      const confirmed = await modal.confirm(`是否确认删除用户编号为 "${target}" 的数据项？`);
      if (!confirmed) {
        return;
      }
      await delUser(target);
      modal.msgSuccess('删除成功');
      loadList(query, dateRange);
    },
    [dateRange, loadList, query, selectedIds]
  );

  const handleSubmit = useCallback(async () => {
    const values = await form.validateFields();
    setSubmitting(true);
    try {
      if (values.userId) {
        // 不能修改自己的部门、岗位和角色
        await updateUser(isSelf ? ({ ...values, deptId: null, postIds: null, roleIds: null } as unknown as UserForm) : values);
      } else {
        await addUser(values);
      }
      modal.msgSuccess('操作成功');
      setDialogOpen(false);
      loadList(query, dateRange);
    } finally {
      setSubmitting(false);
    }
  }, [dateRange, form, isSelf, loadList, query]);

  const handleAdd = useCallback(async () => {
    // 初始密码只在新增时读取
    const [{ data }, password] = await Promise.all([getUser(), getConfigKey('sys.user.initPassword')]);
    setRoleOptions(data.roles);
    // 选择部门后才有可选的岗位
    setPostOptions([]);
    form.resetFields();
    form.setFieldValue('password', password.data ?? '');
    setDialogOpen(true);
  }, [form]);

  const handleQuery = useCallback(() => {
    const next = { ...query, pageNum: 1 };
    setQuery(next);
    loadList(next, dateRange);
  }, [dateRange, loadList, query]);

  const handleResetQuery = useCallback(() => {
    setQuery(initialQuery);
    setDateRange(null);
    loadList(initialQuery, null);
  }, [loadList]);

  const closeImportDialog = useCallback(() => {
    setImportOpen(false);
    setImportSubmitting(false);
    setImportUpdateSupport(false);
    setImportFileList([]);
  }, []);

  const handleImportSubmit = useCallback(async () => {
    const formData = new FormData();
    formData.append('file', importFileList[0].originFileObj!);
    setImportSubmitting(true);

    try {
      const response = (await request({
        url: `/system/user/importData?updateSupport=${importUpdateSupport ? 1 : 0}`,
        method: 'post',
        headers: {
          repeatSubmit: false
        },
        data: formData
      })) as { msg?: string };

      closeImportDialog();
      // 后端以 <br/> 分行，正文含 Excel 中用户可控的账号名，按纯文本逐行显示
      modal.alertLines('导入结果', (response.msg || '导入成功').split(/<br\s*\/?>/i));
      loadList(query, dateRange);
    } finally {
      setImportSubmitting(false);
    }
  }, [closeImportDialog, dateRange, importFileList, importUpdateSupport, loadList, query]);

  const tableColumns = useMemo<ColumnsType<UserVO>>(() => {
    const nextColumns: UserTableColumn[] = [
      { title: '用户编号', dataIndex: 'userId', width: 80, align: 'center' as const, hidden: !visibleColumnKeys.has('userId') },
      { title: '用户名称', dataIndex: 'userName', width: 110, align: 'center' as const, ellipsis: true, hidden: !visibleColumnKeys.has('userName') },
      {
        title: '用户昵称',
        dataIndex: 'nickName',
        width: 110,
        align: 'center' as const,
        ellipsis: true,
        hidden: !visibleColumnKeys.has('nickName')
      },
      { title: '部门', dataIndex: 'deptName', width: 85, align: 'center' as const, ellipsis: true, hidden: !visibleColumnKeys.has('deptName') },
      { title: '手机号码', dataIndex: 'phonenumber', width: 110, align: 'center' as const, hidden: !visibleColumnKeys.has('phonenumber') },
      {
        title: '状态',
        dataIndex: 'status',
        width: 70,
        align: 'center' as const,
        hidden: !visibleColumnKeys.has('status'),
        render: (value: string, record) => (
          <Switch
            checked={value === '0'}
            disabled={record.userId === 1 || !auth.hasPermiOr(['system:user:edit'])}
            onChange={async (checked) => {
              const nextStatus = checked ? '0' : '1';
              const confirmed = await modal.confirm(`确认要${nextStatus === '0' ? '启用' : '停用'} "${record.userName}" 用户吗？`);
              if (!confirmed) {
                return;
              }
              await changeUserStatus(record.userId, nextStatus);
              modal.msgSuccess('状态修改成功');
              loadList(query, dateRange);
            }}
          />
        )
      },
      { title: '创建时间', dataIndex: 'createTime', width: 140, align: 'center' as const, hidden: !visibleColumnKeys.has('createTime') },
      {
        title: '操作',
        key: 'action',
        width: 180,
        align: 'center' as const,
        fixed: 'right' as const,
        render: (_, record) => (
          <Space size={4}>
            {record.userId !== 1 && auth.hasPermiOr(['system:user:edit']) && (
              <Tooltip title="修改">
                <Button className="table-action-link" type="link" icon={<EditOutlined />} onClick={() => handleEdit(record.userId)} />
              </Tooltip>
            )}
            {record.userId !== 1 && auth.hasPermiOr(['system:user:remove']) && (
              <Tooltip title="删除">
                <Button className="table-action-link" type="link" icon={<DeleteOutlined />} onClick={() => handleDelete(record.userId)} />
              </Tooltip>
            )}
            {record.userId !== 1 && auth.hasPermiOr(['system:user:resetPwd']) && (
              <Tooltip title="重置密码">
                <Button
                  className="table-action-link"
                  type="link"
                  icon={<KeyOutlined />}
                  onClick={() => {
                    setActiveUser(record);
                    pwdForm.resetFields();
                    setPwdDialogOpen(true);
                  }}
                />
              </Tooltip>
            )}
            {record.userId !== 1 && auth.hasPermiOr(['system:user:edit']) && (
              <Tooltip title="分配角色">
                <Button
                  className="table-action-link"
                  type="link"
                  icon={<CheckCircleOutlined />}
                  onClick={() => navigate(`/system/user-auth/role/${record.userId}`)}
                />
              </Tooltip>
            )}
          </Space>
        )
      }
    ];

    return nextColumns.filter((column) => !column.hidden);
  }, [dateRange, handleDelete, handleEdit, loadList, navigate, pwdForm, query, visibleColumnKeys]);

  return (
    <Row gutter={16}>
      <Col xs={24} xl={5}>
        <Card>
          <Input
            allowClear
            placeholder="请输入部门名称"
            prefix={<SearchOutlined />}
            value={deptName}
            onChange={(event) => setDeptName(event.target.value)}
          />
          <Tree
            style={{ marginTop: 12 }}
            treeData={toTreeData(filteredDeptTree)}
            virtual={false}
            blockNode
            expandedKeys={expandedDeptKeys}
            selectedKeys={query.deptId ? [String(query.deptId)] : []}
            onExpand={(keys) => setExpandedDeptKeys(keys as string[])}
            onSelect={(keys) => {
              const next = {
                ...query,
                pageNum: 1,
                // 再次点击已选的部门时取消筛选
                deptId: keys[0] ? String(keys[0]) : ''
              };
              setQuery(next);
              loadList(next, dateRange);
            }}
          />
        </Card>
      </Col>
      <Col xs={24} xl={19}>
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
          {showSearch && (
            <Card>
              <Form layout="inline" className="query-form">
                <Row gutter={16} style={{ width: '100%' }}>
                  <Col xs={24} md={12} xl={6}>
                    <Form.Item label="用户名称" style={{ width: '100%', marginBottom: 12 }}>
                      <Input
                        allowClear
                        placeholder="请输入用户名称"
                        value={query.userName}
                        onChange={(event) => setQuery((prev) => ({ ...prev, userName: event.target.value }))}
                        onPressEnter={handleQuery}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12} xl={6}>
                    <Form.Item label="用户昵称" style={{ width: '100%', marginBottom: 12 }}>
                      <Input
                        allowClear
                        placeholder="请输入用户昵称"
                        value={query.nickName}
                        onChange={(event) => setQuery((prev) => ({ ...prev, nickName: event.target.value }))}
                        onPressEnter={handleQuery}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12} xl={6}>
                    <Form.Item label="手机号码" style={{ width: '100%', marginBottom: 12 }}>
                      <Input
                        allowClear
                        placeholder="请输入手机号码"
                        value={query.phonenumber}
                        onChange={(event) => setQuery((prev) => ({ ...prev, phonenumber: event.target.value }))}
                        onPressEnter={handleQuery}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12} xl={6}>
                    <Form.Item label="状态" style={{ width: '100%', marginBottom: 12 }}>
                      <Select
                        allowClear
                        style={{ width: '100%' }}
                        placeholder="用户状态"
                        value={query.status || undefined}
                        options={dict.sys_normal_disable.map((item) => ({ label: item.label, value: item.value }))}
                        onChange={(value) => setQuery((prev) => ({ ...prev, status: value || '' }))}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={16} xl={8}>
                    <Form.Item label="创建时间" style={{ width: '100%', marginBottom: 0 }}>
                      <DateRangePicker value={dateRange} onChange={setDateRange} />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={8} xl={4}>
                    <Form.Item style={{ marginBottom: 0 }}>
                      <Space>
                        <Button type="primary" icon={<SearchOutlined />} onClick={handleQuery}>
                          搜索
                        </Button>
                        <Button icon={<ReloadOutlined />} onClick={handleResetQuery}>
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
                {auth.hasPermiOr(['system:user:add']) && (
                  <Button className="btn-plain-primary" icon={<PlusOutlined />} onClick={handleAdd}>
                    新增
                  </Button>
                )}
                {auth.hasPermiOr(['system:user:edit']) && (
                  <Button
                    className="btn-plain-success"
                    icon={<EditOutlined />}
                    onClick={() => handleEdit(selectedIds[0])}
                    disabled={selectedIds.length !== 1}
                  >
                    修改
                  </Button>
                )}
                {auth.hasPermiOr(['system:user:remove']) && (
                  <Button className="btn-plain-danger" icon={<DeleteOutlined />} onClick={() => handleDelete()} disabled={selectedIds.length === 0}>
                    删除
                  </Button>
                )}
                <Dropdown
                  trigger={['click']}
                  menu={{
                    items: moreActions,
                    onClick: ({ key }) => {
                      if (key === 'template') {
                        download('/system/user/importTemplate', {}, `user_template_${Date.now()}.xlsx`);
                      }
                      if (key === 'import') {
                        setImportOpen(true);
                      }
                      if (key === 'export') {
                        download('/system/user/export', addDateRange(query, dateRange), `user_${Date.now()}.xlsx`);
                      }
                    }
                  }}
                >
                  <Button>
                    更多
                    <DownOutlined />
                  </Button>
                </Dropdown>
              </Space>
              <div className="right-toolbar-wrap">
                <RightToolbar
                  showSearch={showSearch}
                  columns={columns}
                  onShowSearchChange={setShowSearch}
                  onQueryTable={() => loadList(query, dateRange)}
                  onColumnsChange={setColumns}
                />
              </div>
            </div>

            <Table<UserVO>
              rowKey="userId"
              bordered
              loading={loading}
              columns={tableColumns}
              dataSource={list}
              pagination={false}
              rowSelection={{
                selectedRowKeys: selectedIds,
                columnWidth: 50,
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
                loadList(next, dateRange);
              }}
            />
          </Card>
        </Space>
      </Col>

      <CrudModal
        width={860}
        open={dialogOpen}
        title={editingUserId ? '修改用户' : '新增用户'}
        confirmLoading={submitting}
        onCancel={() => setDialogOpen(false)}
        onOk={handleSubmit}
      >
        <Form form={form} layout="vertical" initialValues={initialForm}>
          <Form.Item name="userId" hidden>
            <Input />
          </Form.Item>
          {editingUserId && (
            <Form.Item name="userName" hidden>
              <Input />
            </Form.Item>
          )}
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="用户昵称" name="nickName" rules={[{ required: true, message: '用户昵称不能为空' }]}>
                <Input maxLength={30} />
              </Form.Item>
            </Col>
            {!isSelf && (
              <Col span={12}>
                <Form.Item label="归属部门" name="deptId">
                  <TreeSelect
                    treeData={toTreeSelectData(enabledDeptTree)}
                    placeholder="请选择归属部门"
                    allowClear
                    treeDefaultExpandAll
                    onChange={async (value: string | number | undefined) => {
                      // 岗位属于部门，更换部门后重新选择
                      form.setFieldValue('postIds', []);
                      setPostOptions((await getPostOptions(value)).data);
                    }}
                  />
                </Form.Item>
              </Col>
            )}
            <Col span={12}>
              <Form.Item label="手机号码" name="phonenumber" rules={[{ pattern: /^1[3456789][0-9]\d{8}$/, message: '请输入正确的手机号码' }]}>
                <Input maxLength={11} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="邮箱" name="email" rules={[{ type: 'email', message: '请输入正确的邮箱地址' }]}>
                <Input maxLength={50} />
              </Form.Item>
            </Col>
            {!editingUserId && (
              <>
                <Col span={12}>
                  <Form.Item
                    label="用户名称"
                    name="userName"
                    rules={[
                      { required: true, message: '用户名称不能为空' },
                      { min: 2, max: 30, message: '用户名称长度必须介于 2 和 30 之间' }
                    ]}
                  >
                    <Input />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item
                    label="用户密码"
                    name="password"
                    rules={[
                      { required: true, message: '用户密码不能为空' },
                      { min: 5, max: 20, message: '用户密码长度必须介于 5 和 20 之间' },
                      { pattern: /^[^<>"'|\\]+$/, message: '不能包含非法字符：< > " \' \\ |' }
                    ]}
                  >
                    <Input.Password />
                  </Form.Item>
                </Col>
              </>
            )}
            <Col span={12}>
              <Form.Item label="用户性别" name="sex">
                <Radio.Group options={dict.sys_user_sex.map((item) => ({ label: item.label, value: item.value }))} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="状态" name="status">
                <Radio.Group options={dict.sys_normal_disable.map((item) => ({ label: item.label, value: item.value }))} />
              </Form.Item>
            </Col>
            {!isSelf && (
              <>
                <Col span={12}>
                  <Form.Item label="岗位" name="postIds">
                    <Select
                      mode="multiple"
                      options={postOptions.map((item) => ({ label: item.postName, value: item.postId, disabled: item.status === '1' }))}
                    />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item label="角色" name="roleIds" rules={[{ required: true, message: '用户角色不能为空' }]}>
                    <Select
                      mode="multiple"
                      options={roleOptions.map((item) => ({ label: item.roleName, value: item.roleId, disabled: item.status === '1' }))}
                    />
                  </Form.Item>
                </Col>
              </>
            )}
            <Col span={24}>
              <Form.Item label="备注" name="remark" rules={[maxLength('备注', 500)]}>
                <Input.TextArea rows={4} />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </CrudModal>

      <CrudModal
        open={importOpen}
        title="用户导入"
        width={400}
        okText="确定"
        cancelText="取消"
        confirmLoading={importSubmitting}
        okButtonProps={{ disabled: importFileList.length === 0 }}
        onCancel={closeImportDialog}
        onOk={handleImportSubmit}
      >
        <Upload.Dragger
          accept=".xlsx,.xls"
          maxCount={1}
          multiple={false}
          fileList={importFileList}
          beforeUpload={() => false}
          onChange={(info) => {
            setImportFileList(info.fileList.slice(-1));
          }}
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined />
          </p>
          <p className="ant-upload-text">将文件拖到此处，或点击上传</p>
          <p className="ant-upload-hint">仅允许导入 xls、xlsx 格式文件。</p>
        </Upload.Dragger>
        <div style={{ marginTop: 16 }}>
          <Checkbox checked={importUpdateSupport} onChange={(event) => setImportUpdateSupport(event.target.checked)}>
            是否更新已经存在的用户数据
          </Checkbox>
        </div>
        <div style={{ marginTop: 8, fontSize: 12, color: 'var(--iq-content-muted)' }}>
          下载模板后按格式填写，再执行导入。
          <Button
            type="link"
            size="small"
            style={{ paddingInline: 6 }}
            onClick={() => download('/system/user/importTemplate', {}, `user_template_${Date.now()}.xlsx`)}
          >
            下载模板
          </Button>
        </div>
      </CrudModal>

      <CrudModal
        open={pwdDialogOpen}
        title={`重置“${activeUser?.userName}”的密码`}
        confirmLoading={pwdSubmitting}
        onCancel={() => setPwdDialogOpen(false)}
        onOk={async () => {
          const values = await pwdForm.validateFields();
          setPwdSubmitting(true);
          try {
            await resetUserPwd(activeUser!.userId, values.password);
            modal.msgSuccess(`修改成功，新密码是：${values.password}`);
            setPwdDialogOpen(false);
          } finally {
            setPwdSubmitting(false);
          }
        }}
      >
        <Form form={pwdForm} layout="vertical" initialValues={{ password: '' }}>
          <Form.Item label="新密码" name="password" rules={newPasswordRules}>
            <Input.Password />
          </Form.Item>
        </Form>
      </CrudModal>
    </Row>
  );
}
