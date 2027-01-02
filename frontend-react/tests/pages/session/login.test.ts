import LoginPage from '@/pages/login';
import { CLIENT_ID, currentPath, open, serveSession, TOKEN } from '../../support/app';
import { backend, fail, offline, ok } from '../../support/backend';
import { navigations } from '../../support/browser';
import { messages, settle } from '../../support/screen';

const captcha = (options: object = {}) =>
  ok({ captchaEnabled: true, registerEnabled: true, mailEnabled: true, forgotPasswordEnabled: true, uuid: 'uuid-1', img: 'IMAGE1', ...options });
const openLogin = (at = '/login') => open(LoginPage, { permissions: null, at });
const credentials = { 用户名: 'admin', 密码: 'admin123', 验证码: '8' };

describe('登录页', () => {
  beforeEach(() => {
    serveSession();
    backend
      .on('GET /auth/code', captcha())
      .on('GET /auth/oauth/providers', ok([]))
      .on('POST /auth/login', ok({ access_token: TOKEN }));
  });

  it('账号、密码和验证码都必填，缺少时不提交', async () => {
    const screen = await openLogin();

    await screen.click('登录');

    expect(await screen.errors()).toEqual({ 用户名: '请输入您的账号', 密码: '请输入您的密码', 验证码: '请输入验证码' });
    expect(backend.calls('POST /auth/login')).toHaveLength(0);
  });

  it('用固定客户端加密提交，绑定浏览器会话后进入原来要访问的页面', async () => {
    const screen = await openLogin('/login?redirect=%2Fuser%2Fprofile%3Ftab%3D2');

    await screen.fill(credentials);
    await screen.click('登录');

    const login = backend.last('POST /auth/login');
    expect(login.body).toEqual({
      username: 'admin',
      password: 'admin123',
      code: '8',
      uuid: 'uuid-1',
      rememberMe: false,
      clientId: CLIENT_ID,
      grantType: 'password'
    });
    expect(login.headers).toMatchObject({ isencrypt: 'true' });
    expect(login.headers.authorization).toBeUndefined();
    expect(backend.last('PUT /auth/browser-session').headers).toMatchObject({ authorization: `Bearer ${TOKEN}`, 'x-xsrf-token': 'csrf-token' });
    expect(currentPath()).toBe('/user/profile?tab=2');
  });

  it.each(['密码', '验证码'])('在%s框按回车也能登录', async (label) => {
    const screen = await openLogin();
    await screen.fill(credentials);

    await screen.field(label).enter();

    expect(backend.calls('POST /auth/login')).toHaveLength(1);
  });

  it('等待登录结果时按钮显示登录中且不能再点', async () => {
    let finish = (_: unknown) => {};
    backend.on('POST /auth/login', () => new Promise((resolve) => (finish = resolve)));
    const screen = await openLogin();
    await screen.fill(credentials);

    const submitting = screen.click('登录');
    await vi.waitFor(() => expect(screen.has('登录中...')).toBe(true));
    expect(screen.find('.ant-btn-loading')).toBeDefined();
    finish(ok({ access_token: TOKEN }));
    await submitting;
    await settle();

    expect(currentPath()).toBe('/index');
  });

  it('关闭验证码后只需账号和密码', async () => {
    backend.on('GET /auth/code', captcha({ captchaEnabled: false, uuid: undefined, img: undefined }));
    const screen = await openLogin();

    expect(screen.find('[placeholder="验证码"]')).toBeUndefined();
    expect(screen.has('刷新验证码')).toBe(false);
    await screen.fill({ 用户名: 'admin', 密码: 'admin123' });
    await screen.click('登录');

    const { body } = backend.last('POST /auth/login');
    expect(body).toMatchObject({ username: 'admin', password: 'admin123' });
    expect(body).not.toHaveProperty('uuid');
  });

  it('后端没有返回验证码开关时按开启处理', async () => {
    backend.on('GET /auth/code', captcha({ captchaEnabled: undefined }));
    const screen = await openLogin();

    expect(screen.find('[placeholder="验证码"]')).toBeDefined();
  });

  it('点击图片刷新验证码并清空已输入的内容', async () => {
    const screen = await openLogin();
    expect(screen.find('img[alt="验证码"]').getAttribute('src')).toBe('data:image/gif;base64,IMAGE1');
    await screen.fill({ 验证码: '8' });
    backend.on('GET /auth/code', captcha({ uuid: 'uuid-2', img: 'IMAGE2' }));

    await screen.click('刷新验证码');

    expect(screen.find('img[alt="验证码"]').getAttribute('src')).toBe('data:image/gif;base64,IMAGE2');
    expect(screen.field('验证码').value()).toBe('');
    await screen.fill(credentials);
    await screen.click('登录');
    expect(backend.last('POST /auth/login').body).toMatchObject({ uuid: 'uuid-2' });
  });

  it('验证码加载失败时提示，仍可点击重新获取', async () => {
    backend.on('GET /auth/code', fail('服务繁忙'));
    const screen = await openLogin();
    expect(messages()).toEqual(['服务繁忙']);
    expect(screen.find('img[alt="验证码"]')).toBeUndefined();
    backend.on('GET /auth/code', captcha());

    await screen.click('刷新验证码');

    expect(screen.find('img[alt="验证码"]').getAttribute('src')).toBe('data:image/gif;base64,IMAGE1');
  });

  it('登录失败只提示一次，刷新验证码后可以重试', async () => {
    backend.on('POST /auth/login', fail('用户不存在或密码错误'));
    const screen = await openLogin();
    await screen.fill(credentials);

    await screen.click('登录');

    expect(messages()).toEqual(['用户不存在或密码错误']);
    expect(screen.find('.ant-alert')).toBeUndefined();
    expect(backend.calls('GET /auth/code')).toHaveLength(2);
    expect(screen.field('验证码').value()).toBe('');
    expect(screen.isDisabled('登录')).toBe(false);
    expect(currentPath()).toBe('/login');
  });

  it('登录后换图失败时不再显示作废的图，重新获取后可以继续', async () => {
    const screen = await openLogin();
    await screen.fill(credentials);
    backend.on('POST /auth/login', fail('验证码错误')).on('GET /auth/code', fail('访问过于频繁，请稍候再试'));

    await screen.click('登录');

    expect(messages()).toContain('访问过于频繁，请稍候再试');
    expect(screen.find('img[alt="验证码"]')).toBeUndefined();
    expect(screen.field('验证码').value()).toBe('');
    backend.on('GET /auth/code', captcha({ uuid: 'uuid-2', img: 'IMAGE2' }));
    await screen.click('刷新验证码');
    expect(screen.find('img[alt="验证码"]').getAttribute('src')).toBe('data:image/gif;base64,IMAGE2');
    await screen.fill({ 验证码: '5' });
    await screen.click('登录');
    expect(backend.last('POST /auth/login').body).toMatchObject({ code: '5', uuid: 'uuid-2' });
  });

  it('点击刷新失败时提示，保留还没用过的图和已填写的内容', async () => {
    const screen = await openLogin();
    await screen.fill(credentials);
    backend.on('GET /auth/code', fail('访问过于频繁，请稍候再试'));

    await screen.click('刷新验证码');

    expect(messages()).toEqual(['访问过于频繁，请稍候再试']);
    expect(screen.find('img[alt="验证码"]').getAttribute('src')).toBe('data:image/gif;base64,IMAGE1');
    await screen.click('登录');
    expect(backend.last('POST /auth/login').body).toMatchObject({ code: '8', uuid: 'uuid-1' });
  });

  it('关闭验证码时登录失败不重新获取验证码', async () => {
    backend.on('GET /auth/code', captcha({ captchaEnabled: false })).on('POST /auth/login', fail('用户不存在或密码错误'));
    const screen = await openLogin();
    await screen.fill({ 用户名: 'admin', 密码: 'wrong' });

    await screen.click('登录');

    expect(backend.calls('GET /auth/code')).toHaveLength(1);
  });

  it('网络中断只提示一次', async () => {
    backend.on('POST /auth/login', offline);
    const screen = await openLogin();
    await screen.fill(credentials);

    await screen.click('登录');

    expect(messages()).toEqual(['后端接口连接异常']);
  });

  it('浏览器会话绑定失败时撤销新登录并说明原因', async () => {
    backend.on('PUT /auth/browser-session', fail('不可用', 503));
    const screen = await openLogin();
    await screen.fill(credentials);

    await screen.click('登录');

    expect(backend.last('POST /auth/logout').headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(messages()).toEqual([]);
    expect(screen.text()).toContain('浏览器会话操作失败（503）');
    expect(currentPath()).toBe('/login');
  });

  it('再次登录时清除上一次的错误说明', async () => {
    backend.on('PUT /auth/browser-session', fail('不可用', 503));
    const screen = await openLogin();
    await screen.fill(credentials);
    await screen.click('登录');
    expect(screen.find('.ant-alert')).toBeDefined();
    backend.on('POST /auth/login', fail('用户不存在或密码错误'));

    await screen.fill(credentials);
    await screen.click('登录');

    expect(screen.find('.ant-alert')).toBeUndefined();
  });

  it('登录响应没有令牌时说明原因', async () => {
    backend.on('POST /auth/login', ok({}));
    const screen = await openLogin();
    await screen.fill(credentials);

    await screen.click('登录');

    expect(screen.text()).toContain('登录响应缺少 access_token');
  });

  it('勾选后只记住用户名，不保存密码', async () => {
    const screen = await openLogin();
    await screen.fill(credentials);
    await screen.check('记住用户名');

    await screen.click('登录');

    expect(localStorage.getItem('username')).toBe('admin');
    expect(localStorage.getItem('rememberMe')).toBe('true');
    expect(localStorage.getItem('password')).toBeNull();
    const again = await openLogin();
    expect(again.values('用户名', '密码')).toEqual({ 用户名: 'admin', 密码: '' });
  });

  it('取消勾选立即清除已记住的用户名', async () => {
    localStorage.setItem('username', 'admin');
    localStorage.setItem('rememberMe', 'true');
    const screen = await openLogin();

    await screen.check('记住用户名');

    expect([localStorage.getItem('username'), localStorage.getItem('rememberMe')]).toEqual([null, null]);
  });

  it('打开页面时清除旧版本保存的密码和未勾选时残留的用户名', async () => {
    for (const rememberMe of ['false', 'true']) {
      localStorage.setItem('username', 'admin');
      localStorage.setItem('password', 'plain');
      localStorage.setItem('rememberMe', rememberMe);

      const screen = await openLogin();

      const kept = rememberMe === 'true' ? 'admin' : null;
      expect(screen.field('用户名').value()).toBe(kept ?? '');
      expect(['username', 'password', 'rememberMe'].map((key) => localStorage.getItem(key))).toEqual([kept, null, kept && 'true']);
    }
  });

  it('没有勾选时登录会清除其他页面留下的用户名', async () => {
    const screen = await openLogin();
    localStorage.setItem('username', 'other');
    localStorage.setItem('rememberMe', 'true');
    localStorage.setItem('password', 'plain');
    await screen.fill(credentials);

    await screen.click('登录');

    expect(['username', 'rememberMe', 'password'].map((key) => localStorage.getItem(key))).toEqual([null, null, null]);
  });

  it('勾选后用户名缺失时显示为空', async () => {
    localStorage.setItem('rememberMe', 'true');

    const screen = await openLogin();

    expect(screen.field('用户名').value()).toBe('');
  });

  it.each([
    [{}, ['忘记密码', '立即注册'], true],
    [{ registerEnabled: false }, ['忘记密码'], false],
    [{ forgotPasswordEnabled: false }, ['立即注册'], false],
    [{ mailEnabled: false }, [], false]
  ])('注册和找回密码入口取决于开关和邮件服务 %j', async (options, links, divided) => {
    backend.on('GET /auth/code', captcha(options));

    const screen = await openLogin();

    expect(screen.buttons().filter((name) => ['忘记密码', '立即注册'].includes(name))).toEqual(links);
    expect(screen.text().includes('|')).toBe(divided);
  });

  it.each([
    ['忘记密码', '/forgot-password'],
    ['立即注册', '/register']
  ])('点击%s进入 %s', async (name, path) => {
    const screen = await openLogin();

    await screen.click(name);

    expect(currentPath()).toBe(path);
  });

  it.each(['登录', '使用 GitHub 登录'])('回跳地址指向站外时“%s”不提交并提示', async (button) => {
    backend.on('GET /auth/oauth/providers', ok([{ providerCode: 'github', providerName: 'GitHub' }]));
    const screen = await openLogin('/login?redirect=%2F%2Fevil.example');
    await screen.fill(credentials);

    await screen.click(button);

    expect(screen.text()).toContain('登录回跳地址无效，请从站内页面重新进入');
    expect(backend.calls('POST /auth/login')).toHaveLength(0);
    expect(navigations).toEqual([]);
  });

  it('没有回跳参数时第三方登录后进入首页', async () => {
    backend.on('GET /auth/oauth/providers', ok([{ providerCode: 'github', providerName: 'GitHub' }]));
    const screen = await openLogin();

    await screen.click('使用 GitHub 登录');

    expect(navigations[0]).toContain('redirect=%2Findex');
  });

  it('回跳参数重复时不采用任何一个', async () => {
    backend.on('GET /auth/oauth/providers', ok([{ providerCode: 'github', providerName: 'GitHub' }]));
    const screen = await openLogin('/login?redirect=%2Findex&redirect=%2Fuser%2Fprofile');
    await screen.fill(credentials);

    await screen.click('登录');
    await screen.click('使用 GitHub 登录');

    expect(screen.text()).toContain('登录回跳地址无效');
    expect(backend.calls('POST /auth/login')).toHaveLength(0);
    expect(navigations).toEqual([]);
  });

  it('空的回跳参数不能用于第三方登录', async () => {
    backend.on('GET /auth/oauth/providers', ok([{ providerCode: 'github', providerName: 'GitHub' }]));
    const screen = await openLogin('/login?redirect');

    await screen.click('使用 GitHub 登录');

    expect(screen.text()).toContain('登录回跳地址无效');
    expect(navigations).toEqual([]);
  });

  it('空的回跳参数同样无效，修正后提示消失', async () => {
    const screen = await openLogin('/login?redirect');
    await screen.fill(credentials);
    await screen.click('登录');
    expect(screen.text()).toContain('登录回跳地址无效');

    const fixed = await openLogin('/login');
    await fixed.fill(credentials);
    await fixed.click('登录');

    expect(fixed.text()).not.toContain('登录回跳地址无效');
  });

  it('列出已启用的第三方登录，点击后带客户端和回跳地址跳转', async () => {
    backend.on(
      'GET /auth/oauth/providers',
      ok([
        { providerCode: 'github', providerName: 'GitHub' },
        { providerCode: 'linuxdo', providerName: 'LINUX DO' }
      ])
    );
    const screen = await openLogin('/login?redirect=%2Fuser%2Fprofile');
    expect(screen.text()).toContain('第三方登录');
    expect(screen.findAll('.ant-divider ~ div .anticon').map((icon) => icon.getAttribute('aria-label'))).toEqual(['github', 'login']);

    await screen.click('使用 LINUX DO 登录');

    expect(navigations).toEqual([`/dev-api/auth/oauth/linuxdo/authorize?clientId=${CLIENT_ID}&redirect=%2Fuser%2Fprofile`]);
    expect(screen.isDisabled('使用 LINUX DO 登录')).toBe(true);
    expect(screen.isDisabled('使用 GitHub 登录')).toBe(false);
  });

  it.each([ok([]), ok(undefined), fail('不可用')])('没有可用的第三方登录时不显示该区域', async (reply) => {
    backend.on('GET /auth/oauth/providers', reply);

    const screen = await openLogin();

    expect(screen.text()).not.toContain('第三方登录');
  });

  it('切换语言后页面文字和校验提示一起变化', async () => {
    const screen = await openLogin();

    await screen.chooseFrom('语言', 'English');
    await screen.click('Login');

    expect(messages()).toEqual(['Switch Language Successful!']);
    expect(await screen.errors()).toEqual({
      Username: 'Please enter your account',
      Password: 'Please enter your password',
      'Verification Code': 'Please enter a verification code'
    });
  });
});
