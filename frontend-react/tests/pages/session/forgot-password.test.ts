import ForgotPasswordPage from '@/pages/forgot-password';
import { currentPath, open } from '../../support/app';
import { backend, fail, ok } from '../../support/backend';
import { messages, settle } from '../../support/screen';

const captcha = (options: object = {}) =>
  ok({ forgotPasswordEnabled: true, mailEnabled: true, captchaEnabled: true, uuid: 'uuid-1', img: 'IMAGE1', ...options });
const openPage = () => open(ForgotPasswordPage, { permissions: null, at: '/forgot-password' });
const request = { 邮箱: 'me@example.com', 邮箱验证码: '123456', 验证码: '8', 新密码: 'Passw0rd!', 确认新密码: 'Passw0rd!' };

/** 倒计时每秒重新计时，逐秒推进。 */
const seconds = async (count: number) => {
  for (let second = 0; second < count; second++) {
    vi.advanceTimersByTime(1000);
    await settle();
  }
};

describe('找回密码页', () => {
  beforeEach(() => {
    backend.on('GET /auth/code', captcha()).on('GET /auth/oauth/providers', ok([])).on('POST /auth/email/code').on('POST /auth/forgot-password');
  });

  it('所有必填项都有提示，缺少时不提交', async () => {
    const screen = await openPage();

    await screen.click('重置密码');

    expect(await screen.errors()).toEqual({
      邮箱: '请输入邮箱',
      邮箱验证码: '请输入邮箱验证码',
      验证码: '请输入验证码',
      新密码: '请输入新密码',
      确认新密码: '请再次输入新密码'
    });
    expect(backend.calls('POST /auth/forgot-password')).toHaveLength(0);
  });

  it.each([
    ['邮箱', 'not-an-email', '请输入正确的邮箱地址'],
    ['新密码', 'Aa1!aaa', '用户密码长度必须介于 8 和 30 之间'],
    ['新密码', `Aa1!${'a'.repeat(27)}`, '用户密码长度必须介于 8 和 30 之间'],
    ['新密码', 'passw0rd!', '密码必须包含大写字母、小写字母、数字和特殊字符'],
    ['确认新密码', 'Passw0rd?', '两次输入的密码不一致']
  ])('%s 填写 %s 时离开输入框就提示', async (label, value, message) => {
    const screen = await openPage();
    await screen.fill({ 新密码: 'Passw0rd!' });

    await screen.field(label).fill(value);
    await screen.field(label).leave();

    expect(await screen.errors()).toEqual({ [label]: message });
  });

  it('加密提交后提示成功并进入登录页', async () => {
    const screen = await openPage();
    await screen.fill(request);

    await screen.click('重置密码');

    const call = backend.last('POST /auth/forgot-password');
    expect(call.headers).toMatchObject({ isencrypt: 'true' });
    expect(call.body).toEqual({
      email: 'me@example.com',
      emailCode: '123456',
      newPassword: 'Passw0rd!',
      code: '8',
      uuid: 'uuid-1'
    });
    expect(messages()).toEqual(['密码重置成功，请使用新密码登录']);
    expect(currentPath()).toBe('/login');
  });

  it('失败时提示原因、刷新图形验证码并可以重试', async () => {
    backend.on('POST /auth/forgot-password', fail('邮箱验证码错误'));
    const screen = await openPage();
    await screen.fill(request);

    await screen.click('重置密码');

    expect(messages()).toEqual(['邮箱验证码错误']);
    expect(currentPath()).toBe('/forgot-password');
    expect(backend.calls('GET /auth/code')).toHaveLength(2);
    expect(screen.field('验证码').value()).toBe('');
    expect(screen.isDisabled('重置密码')).toBe(false);
  });

  it('发送邮箱验证码和提交各用一张图形验证码；答错后换一张图就能重试，其余内容保留', async () => {
    const screen = await openPage();
    await screen.fill({ 邮箱: 'me@example.com', 验证码: '8' });
    backend.on('GET /auth/code', captcha({ uuid: 'uuid-2' }));
    await screen.click('发送验证码');
    expect(backend.last('POST /auth/email/code').body).toMatchObject({ code: '8', uuid: 'uuid-1' });
    expect(screen.field('验证码').value()).toBe('');

    backend.on('POST /auth/forgot-password', fail('验证码错误')).on('GET /auth/code', captcha({ uuid: 'uuid-3' }));
    await screen.fill({ ...request, 验证码: '5' });
    await screen.click('重置密码');
    expect(backend.last('POST /auth/forgot-password').body).toMatchObject({ code: '5', uuid: 'uuid-2' });

    backend.on('POST /auth/forgot-password');
    await screen.fill({ 验证码: '6' });
    await screen.click('重置密码');
    expect(backend.last('POST /auth/forgot-password').body).toEqual({
      email: 'me@example.com',
      emailCode: '123456',
      newPassword: 'Passw0rd!',
      code: '6',
      uuid: 'uuid-3'
    });
    expect(currentPath()).toBe('/login');
  });

  it.each(['重置密码', '发送验证码'])('点击%s后换图失败时不再显示作废的图，重新获取后可以继续', async (button) => {
    const screen = await openPage();
    await screen.fill(request);
    backend.on('POST /auth/forgot-password', fail('验证码错误')).on('GET /auth/code', fail('访问过于频繁，请稍候再试'));

    await screen.click(button);

    expect(messages()).toContain('访问过于频繁，请稍候再试');
    expect(screen.find('img[alt="验证码"]')).toBeUndefined();
    expect(screen.field('验证码').value()).toBe('');
    backend.on('GET /auth/code', captcha({ uuid: 'uuid-2', img: 'IMAGE2' }));
    await screen.click('刷新验证码');
    expect(screen.find('img[alt="验证码"]').getAttribute('src')).toBe('data:image/gif;base64,IMAGE2');
    await screen.fill({ 验证码: '5' });
    await screen.click('重置密码');
    expect(backend.last('POST /auth/forgot-password').body).toMatchObject({ code: '5', uuid: 'uuid-2' });
  });

  it('点击刷新失败时提示，保留还没用过的图和已填写的内容', async () => {
    const screen = await openPage();
    await screen.fill(request);
    backend.on('GET /auth/code', fail('访问过于频繁，请稍候再试'));

    await screen.click('刷新验证码');

    expect(messages()).toEqual(['访问过于频繁，请稍候再试']);
    expect(screen.find('img[alt="验证码"]').getAttribute('src')).toBe('data:image/gif;base64,IMAGE1');
    await screen.click('重置密码');
    expect(backend.last('POST /auth/forgot-password').body).toMatchObject({ code: '8', uuid: 'uuid-1' });
  });

  it('等待结果时按钮不能再点', async () => {
    let finish = (_: unknown) => {};
    backend.on('POST /auth/forgot-password', () => new Promise((resolve) => (finish = resolve)));
    const screen = await openPage();
    await screen.fill(request);

    await screen.click('重置密码');

    expect(screen.isDisabled('重置中...')).toBe(true);
    finish(fail('稍后再试'));
    await settle();
  });

  it('关闭图形验证码后不显示、不要求，失败时也不重新获取', async () => {
    backend
      .on('GET /auth/code', captcha({ captchaEnabled: false, uuid: undefined, img: undefined }))
      .on('POST /auth/forgot-password', fail('邮箱验证码错误'));
    const screen = await openPage();
    expect(screen.find('[placeholder="验证码"]')).toBeUndefined();
    const { 验证码: _, ...rest } = request;
    await screen.fill(rest);

    await screen.click('发送验证码');
    await screen.click('重置密码');

    expect(backend.calls('POST /auth/email/code')).toHaveLength(1);
    expect(backend.last('POST /auth/email/code').body).toEqual({ email: 'me@example.com', scene: 'forgot_password', code: '' });
    expect(backend.calls('POST /auth/forgot-password')).toHaveLength(1);
    expect(backend.calls('GET /auth/code')).toHaveLength(1);
  });

  it('后端没有返回图形验证码开关时按开启处理', async () => {
    backend.on('GET /auth/code', captcha({ captchaEnabled: undefined }));

    expect((await openPage()).find('[placeholder="验证码"]')).toBeDefined();
  });

  it('点击图片刷新图形验证码', async () => {
    const screen = await openPage();
    expect(screen.find('img[alt="验证码"]').getAttribute('src')).toBe('data:image/gif;base64,IMAGE1');
    backend.on('GET /auth/code', captcha({ img: 'IMAGE2' }));

    await screen.click('刷新验证码');

    expect(screen.find('img[alt="验证码"]').getAttribute('src')).toBe('data:image/gif;base64,IMAGE2');
  });

  it.each([{ forgotPasswordEnabled: false }, { mailEnabled: false }])('未开放或没有邮件服务时返回登录页 %j', async (options) => {
    backend.on('GET /auth/code', captcha(options));

    await openPage();

    expect(currentPath()).toBe('/login');
  });

  it('可以返回登录页', async () => {
    const screen = await openPage();

    await screen.click('返回登录');

    expect(currentPath()).toBe('/login');
  });

  it.each([
    [{}, { 邮箱: '请输入邮箱', 验证码: '请输入验证码' }],
    [{ 邮箱: 'bad' }, { 邮箱: '请输入正确的邮箱地址', 验证码: '请输入验证码' }],
    [{ 邮箱: 'me@example.com' }, { 验证码: '请输入验证码' }]
  ])('填写 %j 时不发送邮箱验证码并提示 %j', async (values, errors) => {
    const screen = await openPage();
    await screen.fill(values as Record<string, string>);

    await screen.click('发送验证码');

    expect(await screen.errors()).toEqual(errors);
    expect(backend.calls('POST /auth/email/code')).toHaveLength(0);
  });

  it('发送成功后倒计时 60 秒', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const screen = await openPage();
    await screen.fill({ 邮箱: 'me@example.com', 验证码: '8' });

    await screen.click('发送验证码');

    const call = backend.last('POST /auth/email/code');
    expect(call.body).toEqual({ email: 'me@example.com', scene: 'forgot_password', code: '8', uuid: 'uuid-1' });
    expect(call.headers).toMatchObject({ isencrypt: 'true' });
    expect(messages()).toEqual(['验证码已发送，请检查邮箱']);
    expect(screen.isDisabled('60s 后重试')).toBe(true);
    await seconds(59);
    expect(screen.isDisabled('1s 后重试')).toBe(true);
    await seconds(1);
    expect(screen.isDisabled('发送验证码')).toBe(false);
  });

  it('发送失败时提示原因并刷新图形验证码，不开始倒计时', async () => {
    backend.on('POST /auth/email/code', fail('发送过于频繁'));
    const screen = await openPage();
    await screen.fill({ 邮箱: 'me@example.com', 验证码: '8' });

    await screen.click('发送验证码');

    expect(messages()).toEqual(['发送过于频繁']);
    expect(screen.isDisabled('发送验证码')).toBe(false);
    expect(backend.calls('GET /auth/code')).toHaveLength(2);
  });

  it('发送过程中按钮不能再点', async () => {
    let finish = (_: unknown) => {};
    backend.on('POST /auth/email/code', () => new Promise((resolve) => (finish = resolve)));
    const screen = await openPage();
    await screen.fill({ 邮箱: 'me@example.com', 验证码: '8' });

    await screen.click('发送验证码');

    expect(screen.isDisabled('发送中...')).toBe(true);
    finish(ok());
    await settle();
  });

  it('切换语言后校验提示使用新语言', async () => {
    const screen = await openPage();

    await screen.chooseFrom('语言', 'English');
    await screen.click('Reset Password');

    expect(Object.values(await screen.errors()).filter((message) => /[一-龥]/.test(message))).toEqual([]);
  });
});
