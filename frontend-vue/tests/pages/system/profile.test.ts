import { useUserStore } from '@/store/modules/user';
import ProfilePage from '@/views/system/user/profile/index.vue';
import { currentPath, open } from '../../support/app';
import { backend, fail, ok, page } from '../../support/backend';
import { navigations } from '../../support/browser';
import { confirm, confirmation, dismiss, messages, settle } from '../../support/screen';

const cropped: string[] = [];
// 裁剪组件依赖画布，这里只替换它；页面负责把裁剪结果上传
vi.mock('vue-cropper', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    VueCropper: defineComponent({
      props: ['img', 'autoCropWidth', 'autoCropHeight', 'fixedBox'],
      emits: ['realTime'],
      setup(props, { emit, expose }) {
        const act =
          (name: string) =>
          (...args: unknown[]) =>
            void cropped.push([name, ...args].join(' '));
        expose({
          changeScale: act('缩放'),
          rotateLeft: act('左转'),
          rotateRight: act('右转'),
          getCropBlob: (done: (blob: Blob) => void) => done(new Blob([`裁剪自 ${props.img}`], { type: 'image/png' }))
        });
        emit('realTime', { url: `预览 ${props.img}`, img: { width: `${props.autoCropWidth}px` } });
        return () => h('div', { class: 'cropper' }, props.img);
      }
    })
  };
});

const user = {
  userId: 7,
  userName: 'tom',
  nickName: '汤姆',
  phonenumber: '13800138000',
  email: 'tom@example.com',
  sex: '0',
  deptName: '研发部',
  createTime: '2027-01-01 08:00:00'
};
const github = { identityId: 11, providerName: 'GitHub', status: '0', lastLoginTime: '2027-01-02 09:00:00', passwordConfirmationRequired: true };
const linuxdo = { identityId: 12, providerName: 'LINUX DO', status: '1', lastLoginTime: '', passwordConfirmationRequired: false };
const device = {
  tokenId: 'token-1',
  deviceType: 'pc',
  ipaddr: '127.0.0.1',
  loginLocation: '内网IP',
  os: 'OSX',
  browser: 'Chrome',
  loginTime: Date.parse('2027-01-01T08:00:00')
};

describe('个人中心', () => {
  beforeEach(() => {
    cropped.length = 0;
    backend
      .on('GET /system/user/profile', ok({ user, roleGroup: '审计员', postGroup: '工程师' }))
      .on('GET /monitor/online', page([device]))
      .on('GET /system/user/profile/oauth/identities', ok([github, linuxdo]))
      .on(
        'GET /auth/oauth/providers',
        ok([
          { providerCode: 'github', providerName: 'GitHub' },
          { providerCode: 'linuxdo', providerName: 'LINUX DO' }
        ])
      );
  });

  const openPage = async (tab?: string) => {
    const screen = await open(ProfilePage, { permissions: [], roles: ['common'], userId: 7, at: '/user/profile' });
    if (tab) await screen.tab(tab);
    backend.forget();
    return screen;
  };

  it('显示个人信息', async () => {
    const screen = await openPage();

    expect([...document.querySelectorAll('.list-group-item')].map((item) => item.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
      '用户名称 tom',
      '手机号码 13800138000',
      '用户邮箱 tom@example.com',
      '所属部门 研发部 / 工程师',
      '所属角色 审计员',
      '创建日期 2027-01-01 08:00:00'
    ]);
    expect(screen.values('用户昵称', '手机号码', '邮箱', '性别')).toEqual({
      用户昵称: '汤姆',
      手机号码: '13800138000',
      邮箱: 'tom@example.com',
      性别: '男'
    });
  });

  it('没有部门时不显示部门和岗位', async () => {
    backend.on('GET /system/user/profile', ok({ user: { ...user, deptName: '' }, roleGroup: '', postGroup: '工程师' }));

    const screen = await openPage();

    expect(screen.text()).not.toContain('/ 工程师');
  });

  describe('基本资料', () => {
    beforeEach(() => backend.on('PUT /system/user/profile'));

    it('保存修改后的内容', async () => {
      const screen = await openPage();
      await screen.fill({ 用户昵称: '汤米', 手机号码: '13900139000', 邮箱: 'tommy@example.com', 性别: '女' });

      await screen.click('保存');

      expect(backend.last('PUT /system/user/profile').body).toMatchObject({
        nickName: '汤米',
        phonenumber: '13900139000',
        email: 'tommy@example.com',
        sex: '1'
      });
      expect(messages()).toEqual(['修改成功']);
    });

    it('为空或格式错误时提示，不提交', async () => {
      const screen = await openPage();
      await screen.fill({ 用户昵称: '', 手机号码: '', 邮箱: '' });
      await screen.click('保存');
      expect(await screen.errors()).toEqual({ 用户昵称: '用户昵称不能为空', 手机号码: '手机号码不能为空', 邮箱: '邮箱地址不能为空' });

      await screen.fill({ 用户昵称: 'x', 手机号码: '12345678901', 邮箱: 'a@' });
      await screen.click('保存');
      await vi.waitFor(async () => expect(await screen.errors()).toEqual({ 手机号码: '请输入正确的手机号码', 邮箱: '请输入正确的邮箱地址' }));

      expect(['用户昵称', '手机号码', '邮箱'].map((label) => screen.field(label).limit)).toEqual([30, 11, 50]);
      expect(backend.calls()).toEqual([]);
    });

    it('关闭后离开个人中心', async () => {
      const screen = await openPage();

      await screen.click('关闭');

      expect(currentPath()).not.toBe('/user/profile');
    });
  });

  describe('修改密码', () => {
    beforeEach(() => backend.on('PUT /system/user/profile/updatePwd'));
    const good = { 旧密码: 'Old@1234', 新密码: 'New@1234', 确认密码: 'New@1234' };

    it('提交旧密码和新密码', async () => {
      const screen = await openPage('修改密码');
      await screen.fill(good);

      await screen.click('保存');

      expect(backend.last('PUT /system/user/profile/updatePwd').body).toEqual({ oldPassword: 'Old@1234', newPassword: 'New@1234' });
      expect(messages()).toEqual(['修改成功']);
    });

    it('为空时提示', async () => {
      const screen = await openPage('修改密码');

      await screen.click('保存');

      expect(await screen.errors()).toEqual({ 旧密码: '旧密码不能为空', 新密码: '新密码不能为空', 确认密码: '确认密码不能为空' });
      expect(backend.calls()).toEqual([]);
    });

    it.each([
      [{ 新密码: 'New@123', 确认密码: 'New@123' }, { 新密码: '密码长度必须介于 8 和 30 之间' }],
      [{ 新密码: 'new@1234', 确认密码: 'new@1234' }, { 新密码: '密码必须包含大写字母、小写字母、数字和特殊字符（@$!%*?&）' }],
      [{ 确认密码: 'New@12345' }, { 确认密码: '两次输入的密码不一致' }]
    ])('不符合要求时提示 %j', async (values, errors) => {
      const screen = await openPage('修改密码');
      await screen.fill({ ...good, ...values });

      await screen.click('保存');

      expect(await screen.errors()).toEqual(errors);
      expect(backend.calls()).toEqual([]);
    });

    it('旧密码错误时只提示一次；关闭后离开个人中心', async () => {
      backend.on('PUT /system/user/profile/updatePwd', fail('修改密码失败，旧密码错误'));
      const screen = await openPage('修改密码');
      await screen.fill(good);
      await screen.click('保存');
      expect(messages()).toEqual(['修改密码失败，旧密码错误']);

      await screen.click('关闭');

      expect(currentPath()).not.toBe('/user/profile');
    });
  });

  describe('在线设备', () => {
    it('列出设备，确认后删除并刷新页面', async () => {
      backend.on('DELETE /monitor/online/myself/:id');
      const screen = await openPage('在线设备');
      const [row] = screen.rows();
      expect(row.values()).toEqual({
        设备类型: 'PC',
        主机: '127.0.0.1',
        登录地点: '内网IP',
        操作系统: 'OSX',
        浏览器: 'Chrome',
        登录时间: '2027-01-01 08:00:00'
      });

      await row.click('删除');
      expect(confirmation()).toBe('删除设备后，在该设备登录需要重新进行验证');
      expect(backend.calls()).toEqual([]);
      await confirm();

      expect(backend.last('DELETE /monitor/online/myself/:id').path).toBe('/monitor/online/myself/token-1');
      expect(messages()).toEqual(['删除成功']);
      expect(currentPath()).toBe('/redirect/user/profile');
    });

    it('取消确认时不删除，后端拒绝时只提示一次', async () => {
      const screen = await openPage('在线设备');
      await screen.rows()[0].click('删除');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      backend.on('DELETE /monitor/online/myself/:id', fail('设备已离线'));
      await screen.rows()[0].click('删除');
      await confirm();

      expect(messages()).toEqual(['设备已离线']);
      expect(currentPath()).toBe('/user/profile');
    });
  });

  describe('账号关联', () => {
    it('列出已绑定的第三方账号', async () => {
      const screen = await openPage('账号关联');

      expect(screen.rows().map((row) => row.values())).toEqual([
        { 第三方平台: 'GitHub', 状态: '已绑定', 最近登录: '2027-01-02 09:00:00' },
        { 第三方平台: 'LINUX DO', 状态: '已停用', 最近登录: '' }
      ]);
    });

    it('没有绑定且没有可用平台时，提示并禁止绑定', async () => {
      backend.on('GET /system/user/profile/oauth/identities', ok([])).on('GET /auth/oauth/providers', ok([]));

      const screen = await openPage('账号关联');

      expect(screen.text()).toContain('尚未绑定第三方账号');
      expect(screen.isDisabled('绑定第三方账号')).toBe(true);
    });

    it('选择平台后前往授权，完成后回到个人中心', async () => {
      backend.on('GET /system/user/profile/oauth/:provider/bind/authorize', ok('https://github.com/login/oauth'));
      const screen = await openPage('账号关联');
      await screen.click('绑定第三方账号');
      const dialog = screen.dialog();
      await dialog.click('继续授权');
      expect(messages()).toEqual(['请选择第三方平台']);
      expect(backend.calls()).toEqual([]);

      expect(await dialog.field('第三方平台').options()).toEqual(['GitHub', 'LINUX DO']);
      await dialog.fill({ 第三方平台: 'GitHub' });
      await dialog.click('继续授权');

      const request = backend.last('GET /system/user/profile/oauth/:provider/bind/authorize');
      expect([request.params.provider, request.query]).toEqual(['github', { redirect: '/user/profile' }]);
      expect(navigations).toEqual(['https://github.com/login/oauth']);
    });

    it('获取授权地址失败后可以重试或取消', async () => {
      backend.on('GET /system/user/profile/oauth/:provider/bind/authorize', fail('平台未启用'));
      const screen = await openPage('账号关联');
      await screen.click('绑定第三方账号');
      await screen.dialog().fill({ 第三方平台: 'GitHub' });
      await screen.dialog().click('继续授权');
      expect(messages()).toEqual(['平台未启用']);
      expect(screen.dialog().isDisabled('继续授权')).toBe(false);

      await screen.dialog().click('取消');
      expect(screen.hasDialog()).toBe(false);
      await screen.click('绑定第三方账号');
      await screen.dialog().close();

      expect(screen.hasDialog()).toBe(false);
      expect(navigations).toEqual([]);
    });

    describe('解绑', () => {
      const UNBIND = 'POST /system/user/profile/oauth/identities/:id/unbind';
      beforeEach(() => backend.on(UNBIND));

      it('需要密码时必须填写当前密码，成功后刷新', async () => {
        const screen = await openPage('账号关联');
        await screen.row('GitHub').click('解绑');
        const dialog = screen.dialog();
        expect(dialog.text()).toContain('确认解绑 GitHub？');
        await dialog.click('确认解绑');
        expect(messages()).toEqual(['请输入当前密码']);
        expect(backend.calls()).toEqual([]);

        await dialog.fill({ 当前密码: 'Old@1234' });
        await dialog.click('确认解绑');

        expect(backend.last(UNBIND)).toMatchObject({ params: { id: '11' }, body: { currentPassword: 'Old@1234' } });
        expect(screen.hasDialog()).toBe(false);
        expect(backend.calls('GET /system/user/profile/oauth/identities')).toHaveLength(1);
      });

      it('不需要密码时直接确认', async () => {
        const screen = await openPage('账号关联');
        await screen.row('LINUX DO').click('解绑');
        expect(screen.dialog().labels()).toEqual([]);

        await screen.dialog().click('确认解绑');

        expect(backend.last(UNBIND).params).toEqual({ id: '12' });
        expect(backend.last(UNBIND).body ?? {}).not.toHaveProperty('currentPassword');
      });

      it('失败后保留对话框；取消后再次打开时不保留密码', async () => {
        backend.on(UNBIND, fail('当前密码错误'));
        const screen = await openPage('账号关联');
        await screen.row('GitHub').click('解绑');
        await screen.dialog().fill({ 当前密码: 'wrong' });
        await screen.dialog().click('确认解绑');
        expect(messages()).toEqual(['当前密码错误']);
        expect(screen.dialog().isDisabled('确认解绑')).toBe(false);
        await screen.dialog().click('取消');
        expect(screen.hasDialog()).toBe(false);

        await screen.row('GitHub').click('解绑');

        expect(screen.dialog().field('当前密码').value()).toBe('');
        await screen.dialog().close();
        expect(screen.hasDialog()).toBe(false);
      });
    });
  });

  describe('头像', () => {
    const AVATAR = 'POST /system/user/profile/avatar';
    const openCropper = async () => {
      const screen = await openPage();
      await screen.press('.user-info-head');
      await vi.waitFor(() => expect(document.querySelector('.cropper')).not.toBeNull());
      return { screen, dialog: screen.dialog() };
    };
    const choose = async (type: string) => {
      const input = document.querySelector<HTMLInputElement>('.el-dialog input[type="file"]')!;
      Object.defineProperty(input, 'files', { value: [new File(['x'], '照片.png', { type })], configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
    };
    const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('.el-dialog__body button')];

    it('选择图片、调整并上传裁剪结果，立即更新头像', async () => {
      backend.on(AVATAR, ok({ imgUrl: '/avatar/new.png' }));
      const { screen, dialog } = await openCropper();
      expect(dialog.title).toBe('修改头像');
      await choose('image/png');
      await vi.waitFor(() => expect(document.querySelector('.cropper')!.textContent).toMatch(/^data:image\/png/));

      for (const button of buttons().slice(1, 5)) button.click();
      await settle();
      expect(cropped).toEqual(['缩放 1', '缩放 -1', '左转', '右转']);
      await dialog.click('提交');

      const file = backend.last(AVATAR).body.get('avatarfile') as File;
      expect([file.name, await file.text()]).toEqual(['照片.png', expect.stringContaining('裁剪自 data:image/png')]);
      expect(messages()).toEqual(['修改成功']);
      expect(useUserStore().avatar).toBe('/avatar/new.png');
      expect(screen.hasDialog()).toBe(false);
      expect(screen.find('.user-info-head img').getAttribute('src')).toBe('/avatar/new.png');
    });

    it('显示裁剪预览；不是图片的文件不能选择', async () => {
      await openCropper();
      expect(document.querySelector('.avatar-upload-preview img')!.getAttribute('src')).toMatch(/^预览/);

      await choose('application/pdf');

      expect(messages()).toEqual(['文件格式错误，请上传图片类型,如：JPG，PNG后缀的文件。']);
      expect(document.querySelector('.cropper')!.textContent).not.toMatch(/^data:/);
    });

    it('关闭时放弃已选择的图片', async () => {
      const { screen, dialog } = await openCropper();
      const before = screen.find('.user-info-head img').getAttribute('src');
      await choose('image/png');
      await vi.waitFor(() => expect(document.querySelector('.cropper')!.textContent).toMatch(/^data:/));

      await dialog.close();

      expect(screen.find('.user-info-head img').getAttribute('src')).toBe(before);
      expect(backend.calls()).toEqual([]);
    });

    it.each([
      [fail('头像上传失败，请联系管理员'), '头像上传失败，请联系管理员'],
      [ok(), '头像上传响应 data.imgUrl 不能为空'],
      [ok({ imgUrl: ' ' }), '头像上传响应 data.imgUrl 不能为空'],
      [ok({ imgUrl: 1 }), '头像上传响应 data.imgUrl 不能为空']
    ])('上传失败时只提示一次，头像不变 %#', async (reply, message) => {
      backend.on(AVATAR, reply);
      const { screen, dialog } = await openCropper();

      await dialog.click('提交');

      expect(messages()).toEqual([message]);
      expect(useUserStore().avatar).toBe('');
      expect(screen.hasDialog()).toBe(true);
    });
  });
});
