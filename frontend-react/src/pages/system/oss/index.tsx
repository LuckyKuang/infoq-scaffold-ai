import { useCallback, useEffect, useState } from 'react';
import {
  DeleteOutlined,
  DownloadOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  SettingOutlined,
  UploadOutlined
} from '@ant-design/icons';
import { Button, Card, Col, Form, Image, Input, Row, Space, Table, Tooltip, Upload } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { RcFile, UploadFile } from 'antd/es/upload/interface';
import { useNavigate } from 'react-router-dom';
import { delOss, listOss, uploadOss } from '@/api/system/oss';
import { getConfigKey, updateConfigByKey } from '@/api/system/config';
import type { OssQuery, OssVO } from '@/api/system/oss/types';
import DateRangePicker, { type DateRange } from '@/components/DateRangePicker';
import Pagination from '@/components/Pagination';
import RightToolbar from '@/components/RightToolbar';
import CrudModal from '@/components/CrudModal';
import modal from '@/utils/modal';
import auth from '@/utils/permission';
import { addDateRange } from '@/utils/scaffold';
import { download } from '@/utils/request';
import { sortableBy, sortedBy } from '@/utils/table-sort';
import { type UploadKind, uploadKinds, uploadRefusal } from '@/utils/upload-rules';

const initialQuery: OssQuery = {
  pageNum: 1,
  pageSize: 10,
  fileName: '',
  originalName: '',
  fileSuffix: '',
  createTime: '',
  service: '',
  orderByColumn: 'createTime',
  isAsc: 'ascending'
};

const isImage = (suffix: string) => ['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(suffix.toLowerCase());

const PREVIEW_KEY = 'sys.oss.previewListResource';
const MAX_SIZE_MB = 5;

export default function OssPage() {
  const navigate = useNavigate();
  const [query, setQuery] = useState<OssQuery>(initialQuery);
  const [dateRange, setDateRange] = useState<DateRange>(null);
  const [loading, setLoading] = useState(false);
  const [showSearch, setShowSearch] = useState(true);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewListResource, setPreviewListResource] = useState(true);
  const [list, setList] = useState<OssVO[]>([]);
  const [total, setTotal] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Array<string | number>>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [uploadKind, setUploadKind] = useState<UploadKind>('file');
  const [uploading, setUploading] = useState(false);
  const [pendingFile, setPendingFile] = useState<UploadFile>();
  const upload = uploadKinds[uploadKind];

  const loadPreviewSetting = useCallback(async () => {
    setPreviewLoading(true);
    try {
      const response = await getConfigKey(PREVIEW_KEY);
      setPreviewListResource(response.data !== 'false');
    } finally {
      setPreviewLoading(false);
    }
  }, []);

  const loadList = useCallback(async (nextQuery: OssQuery, nextRange: DateRange) => {
    setLoading(true);
    try {
      const response = await listOss(addDateRange(nextQuery, nextRange, 'CreateTime'));
      setList(response.rows);
      setTotal(response.total);
      setSelectedIds([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPreviewSetting();
    loadList(initialQuery, null);
  }, [loadList, loadPreviewSetting]);

  const columns: ColumnsType<OssVO> = [
    {
      title: '文件名',
      dataIndex: 'fileName',
      align: 'center'
    },
    {
      title: '原名',
      dataIndex: 'originalName',
      align: 'center'
    },
    {
      title: '文件后缀',
      dataIndex: 'fileSuffix',
      width: 120,
      align: 'center'
    },
    {
      title: '文件展示',
      dataIndex: 'url',
      render: (value: string, record) =>
        previewListResource && isImage(record.fileSuffix) ? (
          <Image src={value} width={88} height={88} style={{ objectFit: 'cover' }} />
        ) : (
          <span>{value}</span>
        )
    },
    {
      title: '创建时间',
      dataIndex: 'createTime',
      width: 160,
      align: 'center',
      ...sortableBy('createTime', query)
    },
    {
      title: '上传人',
      dataIndex: 'createByName',
      width: 120,
      align: 'center'
    },
    {
      title: '服务商',
      dataIndex: 'service',
      width: 120,
      align: 'center',
      ...sortableBy('service', query)
    },
    {
      title: '操作',
      key: 'action',
      width: 160,
      align: 'center',
      fixed: 'right',
      render: (_, record) => (
        <Space size={4}>
          {auth.hasPermiOr(['system:oss:download']) && (
            <Tooltip title="下载">
              <Button
                type="link"
                icon={<DownloadOutlined />}
                onClick={() => download(`/resource/oss/download/${record.ossId}`, {}, record.originalName, 'get')}
              />
            </Tooltip>
          )}
          {auth.hasPermiOr(['system:oss:remove']) && (
            <Tooltip title="删除">
              <Button danger type="link" icon={<DeleteOutlined />} onClick={() => handleDelete(record.ossId)} />
            </Tooltip>
          )}
        </Space>
      )
    }
  ];

  const handleDelete = async (target: string | number | Array<string | number>) => {
    const confirmed = await modal.confirm(`是否确认删除OSS对象存储编号为 "${target}" 的数据项？`);
    if (!confirmed) {
      return;
    }
    await delOss(target);
    modal.msgSuccess('删除成功');
    loadList(query, dateRange);
  };

  const handlePreviewListResource = async () => {
    setPreviewLoading(true);
    try {
      await updateConfigByKey(PREVIEW_KEY, !previewListResource);
      modal.msgSuccess(previewListResource ? '停用成功' : '启用成功');
      await loadPreviewSetting();
    } finally {
      setPreviewLoading(false);
    }
  };

  // 换一个文件、移除或离开页面时释放缩略图
  useEffect(
    () => () => {
      if (pendingFile?.thumbUrl) URL.revokeObjectURL(pendingFile.thumbUrl);
    },
    [pendingFile]
  );

  const openUploadDialog = (kind: UploadKind) => {
    setUploadKind(kind);
    setPendingFile(undefined);
    setDialogOpen(true);
  };

  const selectFile = (file: RcFile) => {
    const reason = uploadRefusal(file, uploadKind, upload.types, MAX_SIZE_MB);
    if (reason) {
      modal.msgError(reason);
    } else {
      const thumbUrl = uploadKind === 'image' ? URL.createObjectURL(file) : undefined;
      setPendingFile({ uid: file.uid, name: file.name, status: 'done', originFileObj: file, thumbUrl });
    }
    // 点“确定”时才上传
    return Upload.LIST_IGNORE;
  };

  const handleUploadSubmit = async () => {
    if (!pendingFile) {
      modal.msgWarning('请选择要上传的文件');
      return;
    }
    setUploading(true);
    modal.loading(`正在上传${upload.name}，请稍候...`);
    try {
      await uploadOss(pendingFile.originFileObj!);
      modal.msgSuccess('上传成功');
      setDialogOpen(false);
      loadList(query, dateRange);
    } finally {
      modal.closeLoading();
      setUploading(false);
    }
  };

  return (
    <Space orientation="vertical" size={12} style={{ width: '100%' }}>
      {showSearch && (
        <Card>
          <Form layout="inline" className="query-form">
            <Row gutter={16} style={{ width: '100%' }}>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="文件名" style={{ width: '100%', marginBottom: 12 }}>
                  <Input
                    allowClear
                    placeholder="请输入文件名"
                    value={query.fileName}
                    onChange={(event) => setQuery((prev) => ({ ...prev, fileName: event.target.value }))}
                    onPressEnter={() => {
                      const next = { ...query, pageNum: 1 };
                      setQuery(next);
                      loadList(next, dateRange);
                    }}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="原名" style={{ width: '100%', marginBottom: 12 }}>
                  <Input
                    allowClear
                    placeholder="请输入原名"
                    value={query.originalName}
                    onChange={(event) => setQuery((prev) => ({ ...prev, originalName: event.target.value }))}
                    onPressEnter={() => {
                      const next = { ...query, pageNum: 1 };
                      setQuery(next);
                      loadList(next, dateRange);
                    }}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="文件后缀" style={{ width: '100%', marginBottom: 12 }}>
                  <Input
                    allowClear
                    placeholder="请输入文件后缀"
                    value={query.fileSuffix}
                    onChange={(event) => setQuery((prev) => ({ ...prev, fileSuffix: event.target.value }))}
                    onPressEnter={() => {
                      const next = { ...query, pageNum: 1 };
                      setQuery(next);
                      loadList(next, dateRange);
                    }}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="创建时间" style={{ width: '100%', marginBottom: 12 }}>
                  <DateRangePicker value={dateRange} onChange={setDateRange} />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item label="服务商" style={{ width: '100%', marginBottom: 12 }}>
                  <Input
                    allowClear
                    placeholder="请输入服务商"
                    value={query.service}
                    onChange={(event) => setQuery((prev) => ({ ...prev, service: event.target.value }))}
                    onPressEnter={() => {
                      const next = { ...query, pageNum: 1 };
                      setQuery(next);
                      loadList(next, dateRange);
                    }}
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
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
          <Space wrap>
            {auth.hasPermiOr(['system:oss:upload']) && (
              <Button className="btn-plain-primary" icon={<UploadOutlined />} onClick={() => openUploadDialog('file')}>
                上传文件
              </Button>
            )}
            {auth.hasPermiOr(['system:oss:upload']) && (
              <Button className="btn-plain-primary" icon={<UploadOutlined />} onClick={() => openUploadDialog('image')}>
                上传图片
              </Button>
            )}
            {auth.hasPermiOr(['system:oss:remove']) && (
              <Button danger icon={<DeleteOutlined />} onClick={() => handleDelete(selectedIds)} disabled={selectedIds.length === 0}>
                删除
              </Button>
            )}
            {auth.hasPermiOr(['system:config:edit']) && (
              <Button
                icon={previewListResource ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                loading={previewLoading}
                className={previewListResource ? 'btn-plain-danger' : 'btn-plain-warning'}
                onClick={handlePreviewListResource}
              >
                预览开关 : {previewListResource ? '禁用' : '启用'}
              </Button>
            )}
            {auth.hasPermiOr(['system:ossConfig:list']) && (
              <Button icon={<SettingOutlined />} onClick={() => navigate('/system/oss-config/index')}>
                配置管理
              </Button>
            )}
          </Space>
          <RightToolbar showSearch={showSearch} onShowSearchChange={setShowSearch} onQueryTable={() => loadList(query, dateRange)} />
        </div>

        <Table<OssVO>
          rowKey="ossId"
          loading={loading}
          bordered
          columns={columns}
          dataSource={list}
          pagination={false}
          onChange={(_, __, sorter) => {
            const next = { ...query, ...sortedBy(sorter) };
            setQuery(next);
            loadList(next, dateRange);
          }}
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
            loadList(next, dateRange);
          }}
        />
      </Card>

      <CrudModal
        open={dialogOpen}
        title={`上传${upload.name}`}
        confirmLoading={uploading}
        onCancel={() => setDialogOpen(false)}
        onOk={handleUploadSubmit}
      >
        <Form layout="vertical">
          <Form.Item label="文件" extra={`请上传大小不超过 ${MAX_SIZE_MB}MB，格式为 ${upload.types.join('/')} 的${upload.name}`}>
            <Upload
              accept={upload.types.map((type) => `.${type}`).join(',')}
              listType={uploadKind === 'image' ? 'picture-card' : 'text'}
              fileList={pendingFile ? [pendingFile] : []}
              beforeUpload={selectFile}
              onRemove={() => setPendingFile(undefined)}
            >
              {pendingFile ? null : uploadKind === 'image' ? <PlusOutlined /> : <Button icon={<UploadOutlined />}>选取文件</Button>}
            </Upload>
          </Form.Item>
        </Form>
      </CrudModal>
    </Space>
  );
}
