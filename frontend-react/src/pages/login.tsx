import { runtimeConfig } from '@/config/runtime';
import { GithubOutlined, LoginOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Divider, Form, Input } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { getCodeImg, getOAuthProviders } from '@/api/login';
import type { LoginData, OAuthProviderOption } from '@/api/types';
import AuthPageShell from '@/components/AuthPageShell';
import CaptchaField from '@/components/CaptchaField';
import SvgIcon from '@/components/SvgIcon';
import { useUserStore } from '@/store/modules/user';
import { useTranslation } from 'react-i18next';
import { requireAppRedirect, toDeploymentRedirect } from '@/utils/auth-redirect';

const forgetUser = () => ['username', 'rememberMe', 'password'].forEach((key) => localStorage.removeItem(key));

export default function LoginPage() {
  const [form] = Form.useForm<LoginData>();
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [captchaEnabled, setCaptchaEnabled] = useState(true);
  const [codeUrl, setCodeUrl] = useState('');
  const [registerEnabled, setRegisterEnabled] = useState(false);
  const [forgotPasswordEnabled, setForgotPasswordEnabled] = useState(false);
  const [oauthProviders, setOauthProviders] = useState<OAuthProviderOption[]>([]);
  const [oauthLoadingProvider, setOauthLoadingProvider] = useState('');
  const [redirectError, setRedirectError] = useState(false);
  const [loginError, setLoginError] = useState('');
  const navigate = useNavigate();
  const login = useUserStore((state) => state.login);
  const { t } = useTranslation();
  const { title } = runtimeConfig;
  const authIconStyle = { color: '#bfbfbf' };

  const getCode = useCallback(async () => {
    try {
      const { data } = await getCodeImg();
      const enabled = data.captchaEnabled ?? true;
      setCaptchaEnabled(enabled);
      setRegisterEnabled(Boolean(data.registerEnabled && data.mailEnabled));
      setForgotPasswordEnabled(Boolean(data.forgotPasswordEnabled && data.mailEnabled));
      setCodeUrl(enabled ? `data:image/gif;base64,${data.img}` : '');
      form.setFieldsValue({ code: '', uuid: data.uuid });
    } catch {
      // 请求层已提示；保留现有图片，可以再次点击刷新
    }
  }, [form]);

  /** 提交过的图已经作废：先清空再换一张，换图失败时也不会留下旧图 */
  const replaceCode = async () => {
    setCodeUrl('');
    form.setFieldsValue({ code: '' });
    await getCode();
  };

  useEffect(() => {
    document.title = title;
    const rememberMe = localStorage.getItem('rememberMe') === 'true';
    if (rememberMe) localStorage.removeItem('password');
    else forgetUser();
    form.setFieldsValue({
      username: rememberMe ? localStorage.getItem('username') || '' : '',
      password: '',
      rememberMe
    });
    getCode();
  }, [form, getCode, title]);

  useEffect(() => {
    getOAuthProviders().then(
      (res) => setOauthProviders(res.data ?? []),
      () => undefined
    );
  }, []);

  /** 读取地址中的回跳参数；无效时提示并返回空。 */
  const readRedirect = (resolve: (value: unknown) => string) => {
    const redirects = searchParams.getAll('redirect');
    try {
      return resolve(redirects.length > 1 ? redirects : redirects[0]);
    } catch {
      setRedirectError(true);
      return undefined;
    }
  };

  const onFinish = async (values: LoginData) => {
    const redirect = readRedirect(requireAppRedirect);
    if (!redirect) return;
    setLoginError('');
    setLoading(true);
    try {
      if (values.rememberMe) {
        localStorage.setItem('username', values.username!);
        localStorage.setItem('rememberMe', 'true');
      } else {
        forgetUser();
      }
      await login(values);
      navigate(redirect);
    } catch (error) {
      // 请求层已提示过的错误不再重复显示
      if (!(error as { notified?: boolean }).notified) setLoginError((error as Error).message);
      if (captchaEnabled) {
        await replaceCode();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleOAuthAuthorize = (provider: OAuthProviderOption) => {
    const redirect = readRedirect(toDeploymentRedirect);
    if (!redirect) return;
    const params = new URLSearchParams({ clientId: runtimeConfig.clientId, redirect });
    setOauthLoadingProvider(provider.providerCode);
    window.location.assign(`${runtimeConfig.apiBase}/auth/oauth/${provider.providerCode}/authorize?${params.toString()}`);
  };

  const renderProviderIcon = (providerCode: string) => {
    return providerCode === 'github' ? <GithubOutlined /> : <LoginOutlined />;
  };

  return (
    <AuthPageShell title={title}>
      {redirectError && <Alert type="error" showIcon title={t('login.invalidRedirect')} style={{ marginBottom: 16 }} />}
      {loginError && <Alert type="error" showIcon title={loginError} style={{ marginBottom: 16 }} />}
      <Form className="auth-login-form" form={form} onFinish={onFinish} initialValues={{ rememberMe: false }}>
        <Form.Item name="uuid" hidden>
          <Input />
        </Form.Item>
        <Form.Item name="username" rules={[{ required: true, message: t('login.rule.username.required') }]} style={{ marginBottom: 22 }}>
          <Input
            size="large"
            placeholder={t('login.username')}
            autoComplete="username"
            prefix={<SvgIcon iconClass="user" size={14} style={authIconStyle} />}
          />
        </Form.Item>
        <Form.Item name="password" rules={[{ required: true, message: t('login.rule.password.required') }]} style={{ marginBottom: 22 }}>
          <Input.Password
            size="large"
            placeholder={t('login.password')}
            autoComplete="current-password"
            prefix={<SvgIcon iconClass="password" size={14} style={authIconStyle} />}
          />
        </Form.Item>
        {captchaEnabled && <CaptchaField image={codeUrl} onRefresh={getCode} />}
        <Form.Item name="rememberMe" valuePropName="checked" style={{ marginBottom: 25 }}>
          <Checkbox
            onChange={(event) => {
              if (!event.target.checked) forgetUser();
            }}
          >
            {t('login.rememberUsername')}
          </Checkbox>
        </Form.Item>
        <Form.Item style={{ marginBottom: 18 }}>
          <Button type="primary" htmlType="submit" loading={loading} block size="large" style={{ height: 40 }}>
            {loading ? t('login.logging') : t('login.login')}
          </Button>
        </Form.Item>
        {(registerEnabled || forgotPasswordEnabled) && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginBottom: 18 }}>
            {forgotPasswordEnabled && <Link to="/forgot-password">{t('login.switchForgotPasswordPage')}</Link>}
            {forgotPasswordEnabled && registerEnabled && <span style={{ color: '#bfbfbf' }}>|</span>}
            {registerEnabled && <Link to="/register">{t('login.switchRegisterPage')}</Link>}
          </div>
        )}
        {oauthProviders.length > 0 && (
          <>
            <Divider plain style={{ margin: '6px 0 14px' }}>
              {t('login.oauthDivider')}
            </Divider>
            <div style={{ display: 'grid', gap: 10 }}>
              {oauthProviders.map((provider) => (
                <Button
                  key={provider.providerCode}
                  block
                  icon={renderProviderIcon(provider.providerCode)}
                  loading={oauthLoadingProvider === provider.providerCode}
                  onClick={() => handleOAuthAuthorize(provider)}
                >
                  {t('login.oauthProvider', { provider: provider.providerName })}
                </Button>
              ))}
            </div>
          </>
        )}
      </Form>
    </AuthPageShell>
  );
}
