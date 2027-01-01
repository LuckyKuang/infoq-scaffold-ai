import OssConfigPage from '@/views/system/oss/config.vue';
import { open } from '../../support/app';
import { backend, fail, ok, page } from '../../support/backend';
import { actions, expectErrorsCleared, expectLimits, expectListRecovers } from '../../support/form';
import { confirm, confirmation, dismiss, messages, settle } from '../../support/screen';

const minio = {
  ossConfigId: 1,
  configKey: 'minio',
  accessKey: 'access',
  secretKey: 'secret',
  bucketName: 'files',
  prefix: 'upload',
  endpoint: '127.0.0.1:9000',
  domain: 'cdn.example.com',
  isHttps: 'N',
  accessPolicy: '1',
  region: 'cn-east',
  status: '0',
  remark: '默认存储'
};
const qiniu = {
  ...minio,
  ossConfigId: 2,
  configKey: 'qiniu',
  bucketName: 'photos',
  prefix: '',
  endpoint: 's3.example.com',
  domain: '',
  isHttps: 'Y',
  accessPolicy: '0',
  region: '',
  status: '1',
  remark: ''
};
const aliyun = { ...qiniu, ossConfigId: 3, configKey: 'aliyun', accessPolicy: '2' };

describe('存储配置', () => {
  beforeEach(() => backend.on('GET /resource/oss/config/list', page([minio, qiniu, aliyun], 25)));

  const openPage = async () => {
    const screen = await open(OssConfigPage);
    backend.forget();
    return screen;
  };
  const query = () => backend.last('GET /resource/oss/config/list').query;
  const labels = ['配置key', '访问站点', '自定义域名', 'accessKey', 'secretKey', '桶名称', '前缀', '是否HTTPS', '桶权限类型', '域', '备注'];
  const blank = { ...Object.fromEntries(labels.map((label) => [label, ''])), 是否HTTPS: '否', 桶权限类型: 'public' };

  it('列出存储配置', async () => {
    const screen = await open(OssConfigPage);

    expect(screen.rows().map((row) => [row.values(), row.isOn('是否默认')])).toEqual([
      [
        {
          配置key: 'minio',
          访问站点: '127.0.0.1:9000',
          自定义域名: 'cdn.example.com',
          桶名称: 'files',
          前缀: 'upload',
          域: 'cn-east',
          桶权限类型: 'public',
          是否默认: ''
        },
        true
      ],
      [
        { 配置key: 'qiniu', 访问站点: 's3.example.com', 自定义域名: '', 桶名称: 'photos', 前缀: '', 域: '', 桶权限类型: 'private', 是否默认: '' },
        false
      ],
      [
        { 配置key: 'aliyun', 访问站点: 's3.example.com', 自定义域名: '', 桶名称: 'photos', 前缀: '', 域: '', 桶权限类型: 'custom', 是否默认: '' },
        false
      ]
    ]);
    expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
  });

  it('选择要显示的列', async () => {
    const screen = await openPage();

    await screen.press('.show-btn button');
    for (const label of ['主键', '配置key', '访问站点', '自定义域名', '桶名称', '前缀', '域', '桶权限类型', '是否默认']) {
      const node = [...document.querySelectorAll('.el-popover .el-tree-node__content')].find((element) => element.textContent === label)!;
      node.querySelector<HTMLInputElement>('input')!.click();
      await settle();
    }

    expect(screen.headers().filter(Boolean)).toEqual(['主键', '操作']);
    expect(screen.rows()[1].values()).toEqual({ 主键: '2' });
  });

  it.each([
    ['add', ['新增'], []],
    ['edit', ['修改'], ['修改']],
    ['remove', ['删除'], ['删除']],
    ['list', [], []]
  ])('只有 %s 权限时只显示对应操作', async (permission, toolbar, row) => {
    const screen = await open(OssConfigPage, { permissions: ['system:ossConfig:list', `system:ossConfig:${permission}`], roles: ['common'] });

    expect(actions(screen)).toEqual({ toolbar, row });
    expect(screen.rows()[0].field('是否默认').disabled).toBe(permission !== 'edit');
  });

  describe('查询', () => {
    it('按全部条件查询，从第一页开始；重置后恢复', async () => {
      const screen = await openPage();
      await screen.goToPage(2);
      expect(query()).toEqual({ pageNum: '2', pageSize: '10' });

      expect(await screen.field('是否默认').options()).toEqual(['是', '否']);
      await screen.fill({ 配置key: 'minio', 桶名称: 'files', 是否默认: '是' });
      await screen.click('搜索');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10', configKey: 'minio', bucketName: 'files', status: '0' });
      await screen.fill({ 是否默认: '否' });
      await screen.click('搜索');
      expect(query()).toMatchObject({ status: '1' });

      await screen.goToPage(2);
      await screen.click('重置');
      expect(query()).toEqual({ pageNum: '1', pageSize: '10' });
      expect(screen.values('配置key', '桶名称', '是否默认')).toEqual({ 配置key: '', 桶名称: '', 是否默认: '' });
    });

    it.each(['配置key', '桶名称'])('在“%s”中按回车开始查询', async (label) => {
      const screen = await openPage();
      await screen.fill({ [label]: 'x' });

      await screen.field(label).enter();

      expect(Object.values(query())).toContain('x');
    });

    it('修改每页条数，隐藏查询条件后刷新', async () => {
      const screen = await openPage();

      await screen.pageSize(20);
      expect(query()).toEqual({ pageNum: '1', pageSize: '20' });

      await screen.click('隐藏搜索');
      expect(screen.has('搜索')).toBe(false);
      await screen.click('刷新');
      expect(backend.calls('GET /resource/oss/config/list')).toHaveLength(2);
    });

    it('没有数据时不显示分页，查询失败后可以继续操作', async () => {
      backend.on('GET /resource/oss/config/list', page([]));
      const screen = await open(OssConfigPage);
      expect(screen.find('.el-pagination')).toBeUndefined();

      await expectListRecovers(screen, 'GET /resource/oss/config/list');
    });
  });

  describe('新增', () => {
    const openForm = async () => {
      const screen = await openPage();
      await screen.click('新增');
      return { screen, form: screen.dialog() };
    };
    const filled = { 配置key: 'aws', 访问站点: 's3.aws.com', accessKey: 'ak', secretKey: 'sk', 桶名称: 'bucket' };

    it('填写后保存并刷新列表', async () => {
      let saving: boolean | undefined;
      const { screen, form } = await openForm();
      backend.on('POST /resource/oss/config', async () => {
        await nextTick();
        saving = Boolean(form.find('.el-button.is-loading'));
        return ok();
      });
      expect(form.title).toBe('添加对象存储配置');
      expect(form.values(...labels)).toEqual(blank);
      expect(form.field('配置key').disabled).toBe(false);

      await form.fill({ ...filled, 自定义域名: 'img.aws.com', 前缀: 'img', 是否HTTPS: '是', 桶权限类型: 'private', 域: 'us-east-1', 备注: '说明' });
      await form.click('确定');

      expect(backend.last('POST /resource/oss/config').body).toEqual({
        configKey: 'aws',
        endpoint: 's3.aws.com',
        domain: 'img.aws.com',
        accessKey: 'ak',
        secretKey: 'sk',
        bucketName: 'bucket',
        prefix: 'img',
        isHttps: 'Y',
        accessPolicy: '0',
        region: 'us-east-1',
        status: '1',
        remark: '说明'
      });
      expect(saving).toBe(true);
      expect(messages()).toEqual(['操作成功']);
      expect(screen.hasDialog()).toBe(false);
      expect(backend.calls('GET /resource/oss/config/list')).toHaveLength(1);
    });

    it('按是否 HTTPS 显示站点和域名的协议', async () => {
      const { form } = await openForm();
      const protocols = () => [...document.querySelectorAll('.el-dialog .el-input__prefix')].map((element) => element.textContent);
      expect(protocols()).toEqual(['http://', 'http://']);

      await form.fill({ 是否HTTPS: '是' });

      expect(protocols()).toEqual(['https://', 'https://']);
    });

    it('必填项为空时提示，不提交', async () => {
      const { form } = await openForm();

      await form.click('确定');

      expect(await form.errors()).toEqual({
        配置key: 'configKey不能为空',
        访问站点: 'endpoint不能为空',
        accessKey: 'accessKey不能为空',
        secretKey: 'secretKey不能为空',
        桶名称: 'bucketName不能为空'
      });
      expect(backend.calls()).toEqual([]);
    });

    it('长度不在范围内时提示', async () => {
      const { form } = await openForm();
      const limits: Record<string, [number, string]> = {
        配置key: [20, 'configKey长度必须介于 2 和 20 之间'],
        访问站点: [100, 'endpoint长度必须介于 2 和 100 之间'],
        accessKey: [100, 'accessKey长度必须介于 2 和 100 之间'],
        secretKey: [100, 'secretKey长度必须介于 2 和 100 之间'],
        桶名称: [100, 'bucketName长度必须介于 2 和 100 之间']
      };

      await expectLimits(form, {
        ...limits,
        自定义域名: [255, '自定义域名长度不能超过255个字符'],
        前缀: [255, '前缀长度不能超过255个字符'],
        域: [255, '域长度不能超过255个字符'],
        备注: [500, '备注长度不能超过500个字符']
      });

      await form.fill({ 自定义域名: '', 前缀: '', 域: '', 备注: '' });
      for (const length of [1, 2]) {
        for (const label of Object.keys(limits)) await form.fill({ [label]: 'a'.repeat(length) });
        for (const label of labels.filter((name) => !['是否HTTPS', '桶权限类型'].includes(name))) await form.field(label).leave();
        expect(await form.errors()).toEqual(
          length === 1 ? Object.fromEntries(Object.entries(limits).map(([label, [, message]]) => [label, message])) : {}
        );
      }
    });

    it('后端拒绝时保留已填写的内容，可以再次提交', async () => {
      backend.on('POST /resource/oss/config', fail('操作配置失败，配置key已存在!'));
      const { form } = await openForm();
      await form.fill(filled);

      await form.click('确定');

      expect(messages()).toEqual(['操作配置失败，配置key已存在!']);
      expect(form.values('配置key', '桶名称')).toEqual({ 配置key: 'aws', 桶名称: 'bucket' });
      expect(form.find('.el-button.is-loading')).toBeUndefined();
    });

    it.each(['取消', '关闭'])('%s修改后再新增，新增表单是空白的', async (way) => {
      backend.on('GET /resource/oss/config/:id', ok(minio));
      const screen = await openPage();
      await screen.row('minio').click('修改');
      await (way === '取消' ? screen.dialog().click('取消') : screen.dialog().close());
      expect(screen.hasDialog()).toBe(false);

      await screen.click('新增');

      expect(screen.dialog().values(...labels)).toEqual(blank);
    });

    it('再次打开表单时不显示上次的校验提示', async () => {
      await expectErrorsCleared(await openPage());
    });
  });

  describe('修改', () => {
    beforeEach(() => {
      backend.on('GET /resource/oss/config/:id', (request) => ok(request.params.id === '1' ? minio : qiniu)).on('PUT /resource/oss/config');
    });

    it('显示原有内容，配置 key 不可修改', async () => {
      const screen = await openPage();
      await screen.row('minio').click('修改');
      const form = screen.dialog();
      expect(form.title).toBe('修改对象存储配置');
      expect(form.values(...labels)).toEqual({
        配置key: 'minio',
        访问站点: '127.0.0.1:9000',
        自定义域名: 'cdn.example.com',
        accessKey: 'access',
        secretKey: 'secret',
        桶名称: 'files',
        前缀: 'upload',
        是否HTTPS: '否',
        桶权限类型: 'public',
        域: 'cn-east',
        备注: '默认存储'
      });
      expect(labels.filter((label) => form.field(label).disabled)).toEqual(['配置key']);

      await form.fill({ 前缀: 'docs', 桶权限类型: 'custom' });
      await form.click('确定');

      expect(backend.last('PUT /resource/oss/config').body).toEqual({ ...minio, prefix: 'docs', accessPolicy: '2' });
      expect(messages()).toEqual(['操作成功']);
    });

    it('后端拒绝后可以再次提交', async () => {
      backend.on('PUT /resource/oss/config', fail('OSS配置不存在'));
      const screen = await openPage();
      await screen.row('minio').click('修改');

      await screen.dialog().click('确定');

      expect(messages()).toEqual(['OSS配置不存在']);
      expect(screen.dialog().find('.el-button.is-loading')).toBeUndefined();
    });

    it('只有选中一行时才能用工具栏修改', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('qiniu').select();
      await screen.row('minio').select();
      expect(screen.isDisabled('修改')).toBe(true);
      await screen.row('minio').select();

      await screen.click('修改');

      expect(screen.dialog().field('配置key').value()).toBe('qiniu');
    });
  });

  describe('切换默认配置', () => {
    beforeEach(() => backend.guardedBy(['system:ossConfig:edit']));

    it('确认后启用，原来的默认配置自动取消', async () => {
      const screen = await openPage();
      backend.on('PUT /resource/oss/config/changeStatus', () => {
        backend.on(
          'GET /resource/oss/config/list',
          page([
            { ...minio, status: '1' },
            { ...qiniu, status: '0' }
          ])
        );
        return ok();
      });

      await screen.row('qiniu').toggle('是否默认');
      expect(confirmation()).toBe('确认要"启用""qiniu"配置吗?');
      expect(backend.calls()).toEqual([]);
      await confirm();

      expect(backend.last('PUT /resource/oss/config/changeStatus').body).toEqual({ ossConfigId: 2, status: '0', configKey: 'qiniu' });
      expect(messages()).toEqual(['启用成功']);
      expect(screen.rows().map((row) => row.isOn('是否默认'))).toEqual([false, true]);
    });

    it('取消确认或后端拒绝时恢复原状态', async () => {
      backend.on('PUT /resource/oss/config/changeStatus', fail('不能直接停用默认OSS配置，请启用其他配置以切换默认'));
      const screen = await openPage();
      await screen.row('qiniu').toggle('是否默认');
      await dismiss();
      expect(screen.row('qiniu').isOn('是否默认')).toBe(false);
      expect(backend.calls()).toEqual([]);

      await screen.row('minio').toggle('是否默认');
      expect(confirmation()).toBe('确认要"停用""minio"配置吗?');
      await confirm();
      expect(messages()).toEqual(['不能直接停用默认OSS配置，请启用其他配置以切换默认']);
      expect(screen.row('minio').isOn('是否默认')).toBe(true);
    });
  });

  describe('删除', () => {
    beforeEach(() => backend.on('DELETE /resource/oss/config/:ids'));

    it('确认后删除并刷新列表，取消时不删除', async () => {
      const screen = await openPage();
      await screen.row('qiniu').click('删除');
      expect(confirmation()).toBe('是否确认删除OSS配置编号为"2"的数据项?');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      await screen.row('qiniu').click('删除');
      await confirm();

      expect(backend.calls().map((call) => `${call.method} ${call.path}`)).toEqual([
        'DELETE /resource/oss/config/2',
        'GET /resource/oss/config/list'
      ]);
      expect(messages()).toEqual(['删除成功']);
    });

    it('删除选中的多个配置，后端拒绝时显示原因', async () => {
      const screen = await openPage();
      expect(screen.isDisabled('删除')).toBe(true);
      await screen.row('qiniu').select();
      await screen.row('aliyun').select();
      await screen.click('删除');
      await confirm();
      expect(backend.last('DELETE /resource/oss/config/:ids').params.ids).toBe('2,3');

      backend.on('DELETE /resource/oss/config/:ids', fail('系统内置, 不可删除!'));
      await screen.row('minio').click('删除');
      await confirm();
      expect(messages().at(-1)).toBe('系统内置, 不可删除!');
    });
  });
});
