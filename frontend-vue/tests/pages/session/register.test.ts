import RegisterPage from '@/views/register.vue';
import { CLIENT_ID, closeApp, currentPath, open } from '../../support/app';
import { backend, fail, ok } from '../../support/backend';
import { dismissBox, messages, settle } from '../../support/screen';

const captcha = (options: object = {}) =>
  ok({ registerEnabled: true, mailEnabled: true, captchaEnabled: true, inviteRegisterEnabled: false, uuid: 'uuid-1', img: 'IMAGE1', ...options });
const openRegister = () => open(RegisterPage, { permissions: null, at: '/register' });
const account = { 邮箱: 'new@example.com', 邮箱验证码: '123456', 验证码: '8', 用户名: 'newbie', 密码: 'Passw0rd!', 确认密码: 'Passw0rd!' };

describe('注册页', () => {
  beforeEach(() => {
    backend
      .on('GET /auth/code', captcha())
      .on('GET /auth/oauth/providers', ok([]))
      .on('GET /auth/invite/code/check')
      .on('POST /auth/email/code')
      .on('POST /auth/register');
  });

  it('所有必填项都有提示，缺少时不提交', async () => {
    backend.on('GET /auth/code', captcha({ inviteRegisterEnabled: true }));
    const screen = await openRegister();

    await screen.click('注册');

    expect(await screen.errors()).toEqual({
      邀请码: '请输入邀请码',
      邮箱: '请输入邮箱',
      邮箱验证码: '请输入邮箱验证码',
      验证码: '请输入验证码',
      用户名: '请输入您的账号',
      密码: '请输入您的密码',
      确认密码: '请再次输入您的密码'
    });
    expect(backend.calls('POST /auth/register')).toHaveLength(0);
  });

  it.each([
    ['邮箱', 'not-an-email', '请输入正确的邮箱地址'],
    ['用户名', 'a', '用户账号长度必须介于 2 和 30 之间'],
    ['用户名', 'a'.repeat(31), '用户账号长度必须介于 2 和 30 之间'],
    ['密码', 'Aa1!aaa', '用户密码长度必须介于 8 和 30 之间'],
    ['密码', `Aa1!${'a'.repeat(27)}`, '用户密码长度必须介于 8 和 30 之间'],
    ['密码', 'passw0rd!', '密码必须包含大写字母、小写字母、数字和特殊字符'],
    ['密码', 'PASSW0RD!', '密码必须包含大写字母、小写字母、数字和特殊字符'],
    ['密码', 'Password!', '密码必须包含大写字母、小写字母、数字和特殊字符'],
    ['密码', 'Passw0rdx', '密码必须包含大写字母、小写字母、数字和特殊字符'],
    ['确认密码', 'Passw0rd?', '两次输入的密码不一致']
  ])('%s 填写 %s 时离开输入框就提示', async (label, value, message) => {
    const screen = await openRegister();
    await screen.fill({ 密码: 'Passw0rd!' });

    await screen.field(label).fill(value);
    await screen.field(label).leave();

    expect(await screen.errors()).toEqual({ [label]: message });
  });

  it.each(['ab', 'a'.repeat(30)])('账号 %s 和 8 位密码在允许范围内', async (username) => {
    const screen = await openRegister();
    await screen.fill({ ...account, 用户名: username, 密码: 'Aa1!aaaa', 确认密码: 'Aa1!aaaa' });

    await screen.click('注册');

    expect(backend.last('POST /auth/register').body).toMatchObject({ username, password: 'Aa1!aaaa' });
  });

  it('加密提交注册信息，确认成功提示后进入登录页', async () => {
    const screen = await openRegister();
    await screen.fill(account);

    await screen.click('注册');

    const call = backend.last('POST /auth/register');
    expect(call.headers).toMatchObject({ isencrypt: 'true' });
    expect(call.body).toEqual({
      inviteCode: '',
      email: 'new@example.com',
      emailCode: '123456',
      username: 'newbie',
      password: 'Passw0rd!',
      code: '8',
      uuid: 'uuid-1',
      clientId: CLIENT_ID,
      grantType: 'password'
    });
    expect(screen.text()).toContain('恭喜你，您的账号 newbie 注册成功！');
    expect(currentPath()).toBe('/register');
    await screen.click('OK');
    expect(currentPath()).toBe('/login');
  });

  it('用右上角关闭成功提示同样进入登录页', async () => {
    const screen = await openRegister();
    await screen.fill(account);
    await screen.click('注册');

    await dismissBox();

    expect(currentPath()).toBe('/login');
  });

  it('用户名中的标签按文字显示', async () => {
    const screen = await openRegister();
    await screen.fill({ ...account, 用户名: '<b>x</b>' });

    await screen.click('注册');

    expect(screen.text()).toContain('您的账号 <b>x</b> 注册成功');
  });

  it.each(['邮箱验证码', '验证码', '密码', '确认密码'])('在%s框按回车也能注册', async (label) => {
    const screen = await openRegister();
    await screen.fill(account);

    await screen.field(label).enter();

    expect(backend.calls('POST /auth/register')).toHaveLength(1);
  });

  it('注册失败时提示原因、刷新验证码并可以重试', async () => {
    backend.on('POST /auth/register', fail('该邮箱已注册'));
    const screen = await openRegister();
    await screen.fill(account);

    await screen.click('注册');

    expect(messages()).toEqual(['该邮箱已注册']);
    expect(backend.calls('GET /auth/code')).toHaveLength(2);
    expect(screen.field('验证码').value()).toBe('');
    expect(screen.isDisabled('注册')).toBe(false);
  });

  it.each(['注册', '发送验证码'])('点击%s后换图失败时不再显示作废的图，重新获取后可以继续', async (button) => {
    const screen = await openRegister();
    await screen.fill(account);
    backend.on('POST /auth/register', fail('验证码错误')).on('GET /auth/code', fail('访问过于频繁，请稍候再试'));

    await screen.click(button);

    expect(messages()).toContain('访问过于频繁，请稍候再试');
    expect(screen.find('img[alt="验证码"]')).toBeUndefined();
    expect(screen.field('验证码').value()).toBe('');
    backend.on('GET /auth/code', captcha({ uuid: 'uuid-2', img: 'IMAGE2' }));
    await screen.click('刷新验证码');
    expect(screen.find('img[alt="验证码"]').getAttribute('src')).toBe('data:image/gif;base64,IMAGE2');
    await screen.fill({ 验证码: '5' });
    await screen.click('注册');
    expect(backend.last('POST /auth/register').body).toMatchObject({ code: '5', uuid: 'uuid-2' });
  });

  it('点击刷新失败时提示，保留还没用过的图和已填写的内容', async () => {
    const screen = await openRegister();
    await screen.fill(account);
    backend.on('GET /auth/code', fail('访问过于频繁，请稍候再试'));

    await screen.click('刷新验证码');

    expect(messages()).toEqual(['访问过于频繁，请稍候再试']);
    expect(screen.find('img[alt="验证码"]').getAttribute('src')).toBe('data:image/gif;base64,IMAGE1');
    await screen.click('注册');
    expect(backend.last('POST /auth/register').body).toMatchObject({ code: '8', uuid: 'uuid-1' });
  });

  it('等待注册结果时按钮不能再点', async () => {
    let finish = (_: unknown) => {};
    backend.on('POST /auth/register', () => new Promise((resolve) => (finish = resolve)));
    const screen = await openRegister();
    await screen.fill(account);

    await screen.click('注册');

    expect(screen.isDisabled('注册中...')).toBe(true);
    finish(fail('稍后再试'));
    await settle();
  });

  describe('关闭图形验证码', () => {
    beforeEach(() => backend.on('GET /auth/code', captcha({ captchaEnabled: false, uuid: undefined, img: undefined })));

    it('不显示也不要求图形验证码，失败时不重新获取', async () => {
      backend.on('POST /auth/register', fail('该邮箱已注册'));
      const screen = await openRegister();
      expect(screen.find('[placeholder="验证码"]')).toBeUndefined();
      const { 验证码: _, ...rest } = account;
      await screen.fill(rest);

      await screen.click('注册');

      expect(backend.last('POST /auth/register').body).toMatchObject({ code: '', uuid: '' });
      expect(backend.calls('GET /auth/code')).toHaveLength(1);
    });

    it('发送邮箱验证码只需要邮箱，也不重新获取图形验证码', async () => {
      const screen = await openRegister();
      await screen.fill({ 邮箱: 'new@example.com' });

      await screen.click('发送验证码');

      expect(backend.calls('POST /auth/email/code')).toHaveLength(1);
      expect(backend.calls('GET /auth/code')).toHaveLength(1);
    });
  });

  it('后端没有返回图形验证码开关时按开启处理', async () => {
    backend.on('GET /auth/code', captcha({ captchaEnabled: undefined }));

    expect((await openRegister()).find('[placeholder="验证码"]')).toBeDefined();
  });

  it('点击图片刷新图形验证码', async () => {
    const screen = await openRegister();
    await screen.fill({ 验证码: '8' });
    backend.on('GET /auth/code', captcha({ img: 'IMAGE2' }));

    await screen.click('刷新验证码');

    expect(screen.find('img[alt="验证码"]').getAttribute('src')).toBe('data:image/gif;base64,IMAGE2');
    expect(screen.field('验证码').value()).toBe('');
  });

  it.each([{ registerEnabled: false }, { mailEnabled: false }])('未开放注册或没有邮件服务时返回登录页 %j', async (options) => {
    backend.on('GET /auth/code', captcha(options));

    await openRegister();

    expect(currentPath()).toBe('/login');
  });

  it('可以返回登录页', async () => {
    const screen = await openRegister();

    await screen.click('使用已有账户登录');

    expect(currentPath()).toBe('/login');
  });

  describe('邮箱验证码', () => {
    it.each([
      [{}, '请输入邮箱'],
      [{ 邮箱: 'bad' }, '请输入正确的邮箱地址'],
      [{ 邮箱: 'new@example.com' }, '请输入验证码']
    ])('填写 %j 时不发送并提示%s', async (values, message) => {
      const screen = await openRegister();
      await screen.fill(values as Record<string, string>);

      await screen.click('发送验证码');

      expect(messages()).toEqual([message]);
      expect(backend.calls('POST /auth/email/code')).toHaveLength(0);
    });

    it('发送成功后提示并倒计时 60 秒', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      const screen = await openRegister();
      await screen.fill({ 邮箱: 'new@example.com', 验证码: '8' });

      await screen.click('发送验证码');

      const call = backend.last('POST /auth/email/code');
      expect(call.body).toEqual({ inviteCode: '', email: 'new@example.com', scene: 'register', code: '8', uuid: 'uuid-1' });
      expect(call.headers).toMatchObject({ isencrypt: 'true' });
      expect(messages()).toEqual(['验证码已发送，请检查邮箱']);
      expect(backend.calls('GET /auth/code')).toHaveLength(2);
      expect(screen.isDisabled('60s 后重试')).toBe(true);
      vi.advanceTimersByTime(59_000);
      await settle();
      expect(screen.isDisabled('1s 后重试')).toBe(true);
      vi.advanceTimersByTime(1_000);
      await settle();
      expect(screen.isDisabled('发送验证码')).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('离开页面时停止倒计时', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      const screen = await openRegister();
      await screen.fill({ 邮箱: 'new@example.com', 验证码: '8' });
      await screen.click('发送验证码');

      closeApp();

      expect(vi.getTimerCount()).toBe(0);
    });

    it('发送失败时提示原因，不开始倒计时并刷新图形验证码', async () => {
      backend.on('POST /auth/email/code', fail('发送过于频繁'));
      const screen = await openRegister();
      await screen.fill({ 邮箱: 'new@example.com', 验证码: '8' });

      await screen.click('发送验证码');

      expect(messages()).toEqual(['发送过于频繁']);
      expect(screen.isDisabled('发送验证码')).toBe(false);
      expect(backend.calls('GET /auth/code')).toHaveLength(2);
    });

    it('发送过程中按钮不能再点', async () => {
      let finish = (_: unknown) => {};
      backend.on('POST /auth/email/code', () => new Promise((resolve) => (finish = resolve)));
      const screen = await openRegister();
      await screen.fill({ 邮箱: 'new@example.com', 验证码: '8' });

      await screen.click('发送验证码');

      expect(screen.isDisabled('发送中...')).toBe(true);
      finish(ok());
      await settle();
    });
  });

  describe('需要邀请码', () => {
    beforeEach(() => backend.on('GET /auth/code', captcha({ inviteRegisterEnabled: true })));
    const enterInvite = async (code: string) => {
      const screen = await openRegister();
      await screen.fill({ 邀请码: code });
      await screen.field('邀请码').leave();
      return screen;
    };

    it('未开启时不显示邀请码', async () => {
      backend.on('GET /auth/code', captcha());

      expect((await openRegister()).find('[placeholder="邀请码"]')).toBeUndefined();
    });

    it('有效的邀请码校验后没有错误提示，可以发送验证码并提交', async () => {
      const screen = await openRegister();
      expect(screen.isDisabled('发送验证码')).toBe(true);

      await screen.fill({ 邀请码: ' INVITE ' });
      await screen.field('邀请码').leave();

      expect(backend.last('GET /auth/invite/code/check').query).toEqual({ inviteCode: 'INVITE' });
      expect(await screen.errors()).toEqual({});
      expect(screen.field('邀请码').value()).toBe('INVITE');
      await screen.fill(account);
      await screen.click('发送验证码');
      expect(backend.last('POST /auth/email/code').body).toMatchObject({ inviteCode: 'INVITE' });
      await screen.fill({ 验证码: '9' });
      await screen.click('注册');
      expect(backend.last('POST /auth/register').body).toMatchObject({ inviteCode: 'INVITE' });
      expect(backend.calls('GET /auth/invite/code/check')).toHaveLength(1);
    });

    it('无效的邀请码提示不可用，不能发送验证码，也不能注册', async () => {
      backend.on('GET /auth/invite/code/check', fail('邀请码已被使用'));
      const screen = await enterInvite('USED');

      expect(messages()).toEqual(['邀请码已被使用']);
      expect(await screen.errors()).toEqual({ 邀请码: '邀请码不可用' });
      expect(screen.isDisabled('发送验证码')).toBe(true);
      await screen.fill(account);
      await screen.click('注册');
      expect(backend.calls('POST /auth/register')).toHaveLength(0);
    });

    it('校验失败后可以再次校验同一个邀请码', async () => {
      backend.on('GET /auth/invite/code/check', fail('稍后再试'));
      const screen = await enterInvite('INVITE');
      backend.on('GET /auth/invite/code/check');

      await screen.field('邀请码').leave();

      expect(await screen.errors()).toEqual({});
      expect(screen.isDisabled('发送验证码')).toBe(false);
    });

    it('修改邀请码后必须重新校验', async () => {
      const screen = await enterInvite('INVITE');

      await screen.fill({ 邀请码: 'OTHER' });

      expect(screen.isDisabled('发送验证码')).toBe(true);
      await screen.field('邀请码').leave();
      expect(backend.last('GET /auth/invite/code/check').query).toEqual({ inviteCode: 'OTHER' });
      expect(screen.isDisabled('发送验证码')).toBe(false);
    });

    it('旧邀请码的结果晚到时不能当作新邀请码有效', async () => {
      const waiting: ((reply: unknown) => void)[] = [];
      backend.on('GET /auth/invite/code/check', () => new Promise((resolve) => waiting.push(resolve)));
      const screen = await enterInvite('FIRST');
      await screen.fill({ 邀请码: 'SECOND' });

      waiting[0](ok());
      await settle();

      expect(screen.isDisabled('发送验证码')).toBe(true);
    });

    it('清空邀请码时提示必填，不查询', async () => {
      const screen = await enterInvite('   ');

      expect(await screen.errors()).toEqual({ 邀请码: '请输入邀请码' });
      expect(backend.calls('GET /auth/invite/code/check')).toHaveLength(0);
    });

    it('刷新图形验证码时发现已取消邀请码要求，则不再需要邀请码', async () => {
      const screen = await enterInvite('INVITE');
      backend.on('GET /auth/code', captcha());

      await screen.click('刷新验证码');

      expect(screen.find('[placeholder="邀请码"]')).toBeUndefined();
      await screen.fill(account);
      await screen.click('注册');
      expect(backend.last('POST /auth/register').body).toMatchObject({ inviteCode: '' });
    });
  });

  it('切换语言后校验提示使用新语言', async () => {
    const screen = await openRegister();

    await screen.chooseFrom('切换语言，当前 中文', 'English');
    await screen.click('Register');

    expect(Object.values(await screen.errors()).filter((message) => /[一-龥]/.test(message))).toEqual([]);
  });
});
