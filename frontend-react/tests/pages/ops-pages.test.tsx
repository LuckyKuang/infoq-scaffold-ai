import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithRouter } from '../helpers/renderWithRouter';
import { useUserStore } from '@/store/modules/user';

const dictOptions = vi.hoisted(() => ({
  sys_yes_no: [
    { label: '是', value: 'Y' },
    { label: '否', value: 'N' }
  ],
  sys_notice_status: [
    { label: '正常', value: '0' },
    { label: '关闭', value: '1' }
  ],
  sys_notice_type: [
    { label: '通知', value: '1' },
    { label: '公告', value: '2' }
  ],
  sys_normal_disable: [
    { label: '正常', value: '0' },
    { label: '停用', value: '1' }
  ],
  sys_grant_type: [
    { label: '密码模式', value: 'password' },
    { label: '短信模式', value: 'sms' }
  ],
  sys_device_type: [{ label: 'PC', value: 'pc' }]
}));

vi.mock('@/hooks/useDictOptions', () => ({
  clearDictCache: vi.fn(),
  default: (...types: string[]) => Object.fromEntries(types.map((type) => [type, dictOptions[type as keyof typeof dictOptions] || []]))
}));

vi.mock('@/components/Pagination', () => ({
  default: () => <div data-testid="pagination" />
}));

vi.mock('@/components/RightToolbar', () => ({
  default: () => <div data-testid="right-toolbar" />
}));

vi.mock('@/components/DictTag', () => ({
  default: ({
    options = [],
    value
  }: {
    options?: Array<{ label: string; value: string | number }>;
    value?: string | number | Array<string | number>;
  }) => {
    const values = Array.isArray(value) ? value.map(String) : value !== undefined ? [String(value)] : [];
    const text = values.map((item) => options.find((option) => String(option.value) === item)?.label || item).join(',');
    return <span>{text}</span>;
  }
}));

vi.mock('@/components/FileUpload', () => ({
  default: () => <div>文件上传控件</div>
}));

vi.mock('@/components/ImageUpload', () => ({
  default: () => <div>图片上传控件</div>
}));

vi.mock('@/utils/modal', () => ({
  default: {
    confirm: vi.fn().mockResolvedValue(true),
    msgSuccess: vi.fn(),
    msgWarning: vi.fn(),
    msgError: vi.fn(),
    loading: vi.fn(),
    closeLoading: vi.fn()
  }
}));

vi.mock('@/api/system/config', () => ({
  listConfig: vi.fn().mockResolvedValue({
    rows: [{ configId: 1, configName: '系统皮肤', configKey: 'sys.index.skinName', configValue: 'blue', configType: 'Y' }],
    total: 1
  }),
  getConfigPanel: vi.fn().mockResolvedValue({
    data: {
      groups: [
        {
          groupKey: 'theme',
          groupName: '界面与主题',
          displayOrder: 20,
          items: [
            {
              configId: 1,
              configName: '系统皮肤',
              configKey: 'sys.index.skinName',
              configValue: 'skin-purple',
              configType: 'Y',
              valueType: 'select',
              defaultValue: 'skin-purple',
              groupKey: 'theme',
              displayOrder: 20,
              options: [{ label: '紫色', value: 'skin-purple' }],
              uiProps: {},
              editable: true,
              editableReason: null,
              remark: '皮肤配置'
            }
          ]
        }
      ]
    }
  }),
  getConfigKey: vi.fn().mockResolvedValue({ data: 'true' }),
  addConfig: vi.fn(),
  delConfig: vi.fn(),
  getConfig: vi.fn(),
  reorderConfig: vi.fn(),
  refreshCache: vi.fn(),
  resetConfigByKey: vi.fn(),
  updateConfigByKey: vi.fn(),
  updateConfig: vi.fn()
}));

vi.mock('@/api/system/notice', () => ({
  listNotice: vi.fn().mockResolvedValue({
    rows: [{ noticeId: 1, noticeTitle: '系统公告', noticeType: '2', status: '0', createByName: 'admin' }],
    total: 1
  }),
  addNotice: vi.fn(),
  delNotice: vi.fn(),
  getNotice: vi.fn(),
  updateNotice: vi.fn()
}));

vi.mock('@/api/system/client', () => ({
  listClient: vi.fn().mockResolvedValue({
    rows: [{ id: 1, clientId: 'pc-web', clientKey: 'pc-web', clientSecret: 'secret', grantTypeList: ['password'], deviceType: 'pc', status: '0' }],
    total: 1
  }),
  addClient: vi.fn(),
  changeStatus: vi.fn(),
  delClient: vi.fn(),
  getClient: vi.fn(),
  updateClient: vi.fn()
}));

vi.mock('@/api/system/dict/type', () => ({
  listType: vi.fn().mockResolvedValue({
    rows: [{ dictId: 1, dictName: '用户状态', dictType: 'sys_user_status', remark: '用户状态字典' }],
    total: 1
  }),
  optionselect: vi.fn().mockResolvedValue({
    data: [{ dictId: 1, dictName: '用户状态', dictType: 'sys_user_status' }]
  }),
  getType: vi.fn().mockResolvedValue({
    data: { dictId: 1, dictName: '用户状态', dictType: 'sys_user_status' }
  }),
  addType: vi.fn(),
  delType: vi.fn(),
  refreshCache: vi.fn(),
  updateType: vi.fn()
}));

vi.mock('@/api/system/dict/data', () => ({
  listData: vi.fn().mockResolvedValue({
    rows: [{ dictCode: 1, dictType: 'sys_user_status', dictLabel: '正常', dictValue: '0', listClass: 'success', cssClass: '' }],
    total: 1
  }),
  getDicts: vi.fn().mockResolvedValue({ data: [] }),
  addData: vi.fn(),
  delData: vi.fn(),
  getData: vi.fn(),
  updateData: vi.fn()
}));

vi.mock('@/api/system/oss', () => ({
  listOss: vi.fn().mockResolvedValue({
    rows: [
      {
        ossId: 1,
        fileName: 'avatar.png',
        originalName: 'avatar.png',
        fileSuffix: '.png',
        service: 'minio',
        url: 'https://cdn.example.com/avatar.png'
      }
    ],
    total: 1
  }),
  delOss: vi.fn(),
  uploadOss: vi.fn().mockResolvedValue({
    code: 200,
    data: {
      ossId: 2,
      fileName: 'local.png',
      url: 'https://cdn.example.com/local.png'
    }
  })
}));

vi.mock('@/api/system/ossConfig', () => ({
  listOssConfig: vi.fn().mockResolvedValue({
    rows: [{ ossConfigId: 1, configKey: 'minio', endpoint: '127.0.0.1', domain: 'cdn.example.com', bucketName: 'avatar', status: '0' }],
    total: 1
  }),
  addOssConfig: vi.fn(),
  changeOssConfigStatus: vi.fn(),
  delOssConfig: vi.fn(),
  getOssConfig: vi.fn(),
  updateOssConfig: vi.fn()
}));

const { default: ConfigPage } = await import('@/pages/system/config/index');
const { default: NoticePage } = await import('@/pages/system/notice/index');
const { default: ClientPage } = await import('@/pages/system/client/index');
const { default: DictTypePage } = await import('@/pages/system/dict/index');
const { default: DictDataPage } = await import('@/pages/system/dict/data');
const { default: OssPage } = await import('@/pages/system/oss/index');
const { default: OssConfigPage } = await import('@/pages/system/oss/config');
const configApi = await import('@/api/system/config');
const noticeApi = await import('@/api/system/notice');
const clientApi = await import('@/api/system/client');
const dictTypeApi = await import('@/api/system/dict/type');
const dictDataApi = await import('@/api/system/dict/data');
const ossApi = await import('@/api/system/oss');
const ossConfigApi = await import('@/api/system/ossConfig');

function asResolvedValue<T>(value: unknown): T {
  return value as T;
}

beforeEach(() => {
  useUserStore.setState({
    roles: ['admin'],
    permissions: ['*:*:*']
  });

  vi.mocked(configApi.listConfig).mockResolvedValue(
    asResolvedValue<Awaited<ReturnType<typeof configApi.listConfig>>>({
      rows: [{ configId: 1, configName: '系统皮肤', configKey: 'sys.index.skinName', configValue: 'blue', configType: 'Y' }],
      total: 1
    })
  );
  vi.mocked(configApi.getConfigPanel).mockResolvedValue(
    asResolvedValue<Awaited<ReturnType<typeof configApi.getConfigPanel>>>({
      data: {
        groups: [
          {
            groupKey: 'theme',
            groupName: '界面与主题',
            displayOrder: 20,
            items: [
              {
                configId: 1,
                configName: '系统皮肤',
                configKey: 'sys.index.skinName',
                configValue: 'skin-purple',
                configType: 'Y',
                valueType: 'select',
                defaultValue: 'skin-purple',
                groupKey: 'theme',
                displayOrder: 20,
                options: [{ label: '紫色', value: 'skin-purple' }],
                uiProps: {},
                editable: true,
                editableReason: null,
                remark: '皮肤配置'
              }
            ]
          }
        ]
      }
    })
  );
  vi.mocked(configApi.getConfigKey).mockResolvedValue(asResolvedValue<Awaited<ReturnType<typeof configApi.getConfigKey>>>({ data: 'true' }));
  vi.mocked(noticeApi.listNotice).mockResolvedValue(
    asResolvedValue<Awaited<ReturnType<typeof noticeApi.listNotice>>>({
      rows: [{ noticeId: 1, noticeTitle: '系统公告', noticeType: '2', status: '0', createByName: 'admin' }],
      total: 1
    })
  );
  vi.mocked(clientApi.listClient).mockResolvedValue(
    asResolvedValue<Awaited<ReturnType<typeof clientApi.listClient>>>({
      rows: [{ id: 1, clientId: 'pc-web', clientKey: 'pc-web', clientSecret: 'secret', grantTypeList: ['password'], deviceType: 'pc', status: '0' }],
      total: 1
    })
  );
  vi.mocked(dictTypeApi.listType).mockResolvedValue(
    asResolvedValue<Awaited<ReturnType<typeof dictTypeApi.listType>>>({
      rows: [{ dictId: 1, dictName: '用户状态', dictType: 'sys_user_status', remark: '用户状态字典' }],
      total: 1
    })
  );
  vi.mocked(dictTypeApi.optionselect).mockResolvedValue(
    asResolvedValue<Awaited<ReturnType<typeof dictTypeApi.optionselect>>>({
      data: [{ dictId: 1, dictName: '用户状态', dictType: 'sys_user_status' }]
    })
  );
  vi.mocked(dictTypeApi.getType).mockResolvedValue(
    asResolvedValue<Awaited<ReturnType<typeof dictTypeApi.getType>>>({
      data: { dictId: 1, dictName: '用户状态', dictType: 'sys_user_status' }
    })
  );
  vi.mocked(dictDataApi.listData).mockResolvedValue(
    asResolvedValue<Awaited<ReturnType<typeof dictDataApi.listData>>>({
      rows: [{ dictCode: 1, dictType: 'sys_user_status', dictLabel: '正常', dictValue: '0', listClass: 'success', cssClass: '' }],
      total: 1
    })
  );
  vi.mocked(ossApi.listOss).mockResolvedValue(
    asResolvedValue<Awaited<ReturnType<typeof ossApi.listOss>>>({
      rows: [
        {
          ossId: 1,
          fileName: 'avatar.png',
          originalName: 'avatar.png',
          fileSuffix: '.png',
          service: 'minio',
          url: 'https://cdn.example.com/avatar.png'
        }
      ],
      total: 1
    })
  );
  vi.mocked(ossApi.uploadOss).mockResolvedValue(
    asResolvedValue<Awaited<ReturnType<typeof ossApi.uploadOss>>>({
      code: 200,
      data: {
        ossId: 2,
        fileName: 'local.png',
        url: 'https://cdn.example.com/local.png'
      }
    })
  );
  vi.mocked(ossConfigApi.listOssConfig).mockResolvedValue(
    asResolvedValue<Awaited<ReturnType<typeof ossConfigApi.listOssConfig>>>({
      rows: [{ ossConfigId: 1, configKey: 'minio', endpoint: '127.0.0.1', domain: 'cdn.example.com', bucketName: 'avatar', status: '0' }],
      total: 1
    })
  );
});

describe('pages/ops', () => {
  it('renders the config page with list data', async () => {
    renderWithRouter(<ConfigPage />, '/system/config');

    expect(await screen.findByText('系统皮肤')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('搜索配置名称、键名或备注')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(configApi.getConfigPanel).toHaveBeenCalled();
    });
  });

  it('renders the notice page with list data', async () => {
    renderWithRouter(<NoticePage />, '/system/notice');

    expect(await screen.findByPlaceholderText('请输入公告标题')).toBeInTheDocument();
    expect(await screen.findByText('系统公告')).toBeInTheDocument();
    await waitFor(() => {
      expect(noticeApi.listNotice).toHaveBeenCalled();
    });
  });

  it('renders the client page with list data', async () => {
    renderWithRouter(<ClientPage />, '/system/client');

    expect(await screen.findByPlaceholderText('请输入客户端key')).toBeInTheDocument();
    expect((await screen.findAllByText('pc-web')).length).toBe(2);
    await waitFor(() => {
      expect(clientApi.listClient).toHaveBeenCalled();
    });
  });

  it('renders the dict type page with list data', async () => {
    renderWithRouter(<DictTypePage />, '/system/dict');

    expect(await screen.findByPlaceholderText('请输入字典名称')).toBeInTheDocument();
    expect(await screen.findByText('用户状态')).toBeInTheDocument();
    await waitFor(() => {
      expect(dictTypeApi.listType).toHaveBeenCalled();
    });
  });

  it('renders the dict data page with the selected dict type', async () => {
    renderWithRouter(<DictDataPage />, '/system/dict-data/index/1');

    expect(await screen.findByText('正常')).toBeInTheDocument();
    await waitFor(() => {
      expect(dictTypeApi.getType).toHaveBeenCalledWith('1');
      expect(dictDataApi.listData).toHaveBeenCalled();
    });
  });

  it('offers the preview switch only to users who may edit system settings', async () => {
    useUserStore.setState({ roles: ['ops'], permissions: ['system:oss:list', 'system:oss:edit'] });
    const { unmount } = renderWithRouter(<OssPage />, '/system/oss');
    expect(await screen.findByPlaceholderText('请输入文件名')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /预览开关/ })).not.toBeInTheDocument();
    unmount();

    useUserStore.setState({ roles: ['ops'], permissions: ['system:oss:list', 'system:config:edit'] });
    renderWithRouter(<OssPage />, '/system/oss');
    expect(await screen.findByRole('button', { name: /预览开关/ })).toBeInTheDocument();
  });

  it('renders the oss page with list data', async () => {
    renderWithRouter(<OssPage />, '/system/oss');

    expect(await screen.findByPlaceholderText('请输入文件名')).toBeInTheDocument();
    expect((await screen.findAllByText('avatar.png')).length).toBe(2);
    await waitFor(() => {
      expect(ossApi.listOss).toHaveBeenCalled();
    });
  });

  it('uploads oss image only after dialog confirmation', async () => {
    renderWithRouter(<OssPage />, '/system/oss');

    expect(await screen.findByPlaceholderText('请输入文件名')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /上传图片/ }));

    const uploadInput = document.querySelector('.oss-pending-upload input[type="file"]') as HTMLInputElement;
    const file = new File(['image'], 'local.png', { type: 'image/png' });
    fireEvent.change(uploadInput, { target: { files: [file] } });

    expect(ossApi.uploadOss).not.toHaveBeenCalled();
    expect(await screen.findByText('local.png')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '确 定' }));

    await waitFor(() => {
      expect(ossApi.uploadOss).toHaveBeenCalledWith(file, 'file');
    });
  });

  it('renders the oss config page with list data', async () => {
    renderWithRouter(<OssConfigPage />, '/system/oss-config/index');

    expect(await screen.findByPlaceholderText('配置key')).toBeInTheDocument();
    expect(await screen.findByText('cdn.example.com')).toBeInTheDocument();
    await waitFor(() => {
      expect(ossConfigApi.listOssConfig).toHaveBeenCalled();
    });
  });

  it('only lets the oss config key be entered when creating a config', async () => {
    vi.mocked(ossConfigApi.getOssConfig).mockResolvedValue(
      asResolvedValue<Awaited<ReturnType<typeof ossConfigApi.getOssConfig>>>({ code: 200, data: { ossConfigId: 1, configKey: 'minio' } })
    );
    const { container } = renderWithRouter(<OssConfigPage />, '/system/oss-config/index');
    await screen.findByText('cdn.example.com');

    fireEvent.click(container.querySelector('tbody .anticon-edit')!.closest('button')!);
    await screen.findByText('修改对象存储配置');
    await waitFor(() => expect(screen.getByLabelText('配置Key')).toHaveValue('minio'));
    expect(screen.getByLabelText('配置Key')).toBeDisabled();
  });

  it('enables the oss config key for a new config', async () => {
    renderWithRouter(<OssConfigPage />, '/system/oss-config/index');
    await screen.findByText('cdn.example.com');

    fireEvent.click(screen.getByRole('button', { name: /新\s*增/ }));
    await screen.findByText('新增对象存储配置');
    expect(screen.getByLabelText('配置Key')).toBeEnabled();
  });
});
