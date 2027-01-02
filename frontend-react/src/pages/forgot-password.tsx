import { runtimeConfig } from '@/config/runtime';
import { App, Button, Form, Input } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { forgotPassword, getCodeImg, sendEmailCode } from '@/api/login';
import type { ForgotPasswordForm } from '@/api/types';
import AuthPageShell from '@/components/AuthPageShell';
import CaptchaField from '@/components/CaptchaField';
import SvgIcon from '@/components/SvgIcon';
import { useTranslation } from 'react-i18next';

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

export default function ForgotPasswordPage() {
  const [form] = Form.useForm<ForgotPasswordForm>();
  const [loading, setLoading] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [captchaEnabled, setCaptchaEnabled] = useState(true);
  const [codeUrl, setCodeUrl] = useState('');
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { message } = App.useApp();
  const { title } = runtimeConfig;
  const authIconStyle = { color: '#bfbfbf' };

  const getCode = useCallback(async () => {
    try {
      const { data } = await getCodeImg();
      if (!data.forgotPasswordEnabled || !data.mailEnabled) {
        navigate('/login', { replace: true });
        return;
      }
      const enabled = data.captchaEnabled ?? true;
      setCaptchaEnabled(enabled);
      setCodeUrl(enabled ? `data:image/gif;base64,${data.img}` : '');
      form.setFieldsValue({ code: '', uuid: data.uuid });
    } catch {
      // 请求层已提示；保留现有图片，可以再次点击刷新
    }
  }, [form, navigate]);

  /** 提交过的图已经作废：先清空再换一张，换图失败时也不会留下旧图 */
  const replaceCode = async () => {
    setCodeUrl('');
    form.setFieldsValue({ code: '' });
    await getCode();
  };

  useEffect(() => {
    if (countdown <= 0) {
      return undefined;
    }
    const timerId = window.setTimeout(() => {
      setCountdown((value) => value - 1);
    }, 1000);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [countdown]);

  useEffect(() => {
    document.title = title;
    getCode();
  }, [getCode, title]);

  const countdownText =
    countdown > 0
      ? t('forgotPassword.countdown', { seconds: countdown })
      : sendingCode
        ? t('forgotPassword.sendingCode')
        : t('forgotPassword.sendCode');

  const handleSendCode = async () => {
    try {
      await form.validateFields(captchaEnabled ? ['email', 'code'] : ['email']);
    } catch {
      return;
    }

    const values = form.getFieldsValue(['email', 'code', 'uuid']);
    setSendingCode(true);
    try {
      await sendEmailCode({
        email: values.email,
        scene: 'forgot_password',
        code: values.code,
        uuid: values.uuid
      });
      message.success(t('forgotPassword.codeSent'));
      setCountdown(60);
    } finally {
      setSendingCode(false);
      if (captchaEnabled) {
        await replaceCode();
      }
    }
  };

  const onFinish = async ({ email, emailCode, newPassword, code, uuid }: ForgotPasswordForm) => {
    setLoading(true);
    try {
      await forgotPassword({ email, emailCode, newPassword, code, uuid });
      message.success(t('forgotPassword.success'));
      navigate('/login');
    } catch {
      if (captchaEnabled) {
        await replaceCode();
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthPageShell title={title}>
      <Form form={form} onFinish={onFinish}>
        <Form.Item name="uuid" hidden>
          <Input />
        </Form.Item>

        <Form.Item
          name="email"
          style={{ marginBottom: 22 }}
          rules={[
            { required: true, message: t('forgotPassword.rule.email.required') },
            { type: 'email', message: t('forgotPassword.rule.email.invalid') }
          ]}
        >
          <Input
            size="large"
            autoComplete="email"
            placeholder={t('forgotPassword.email')}
            prefix={<SvgIcon iconClass="email" size={14} style={authIconStyle} />}
          />
        </Form.Item>

        <div style={{ width: '100%', display: 'grid', gridTemplateColumns: '1fr 132px', gap: 12, marginBottom: 22 }}>
          <Form.Item name="emailCode" style={{ marginBottom: 0 }} rules={[{ required: true, message: t('forgotPassword.rule.emailCode.required') }]}>
            <Input
              size="large"
              autoComplete="one-time-code"
              placeholder={t('forgotPassword.emailCode')}
              prefix={<SvgIcon iconClass="validCode" size={14} style={authIconStyle} />}
            />
          </Form.Item>
          <Button size="large" loading={sendingCode} disabled={countdown > 0} onClick={handleSendCode}>
            {countdownText}
          </Button>
        </div>

        {captchaEnabled && <CaptchaField image={codeUrl} onRefresh={getCode} />}

        <Form.Item
          name="newPassword"
          style={{ marginBottom: 22 }}
          rules={[
            { required: true, message: t('forgotPassword.rule.newPassword.required') },
            { min: 8, max: 30, message: t('forgotPassword.rule.newPassword.length', { min: 8, max: 30 }) },
            { pattern: PASSWORD_REGEX, message: t('forgotPassword.rule.newPassword.pattern') }
          ]}
        >
          <Input.Password
            size="large"
            autoComplete="new-password"
            placeholder={t('forgotPassword.newPassword')}
            prefix={<SvgIcon iconClass="password" size={14} style={authIconStyle} />}
            visibilityToggle={false}
          />
        </Form.Item>

        <Form.Item
          name="confirmPassword"
          dependencies={['newPassword']}
          style={{ marginBottom: 22 }}
          rules={[
            { required: true, message: t('forgotPassword.rule.confirmPassword.required') },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue('newPassword') === value) {
                  return Promise.resolve();
                }
                return Promise.reject(new Error(t('forgotPassword.rule.confirmPassword.equalToPassword')));
              }
            })
          ]}
        >
          <Input.Password
            size="large"
            autoComplete="new-password"
            placeholder={t('forgotPassword.confirmPassword')}
            prefix={<SvgIcon iconClass="password" size={14} style={authIconStyle} />}
            visibilityToggle={false}
          />
        </Form.Item>

        <Form.Item style={{ marginBottom: 0 }}>
          <Button type="primary" htmlType="submit" loading={loading} block size="large" style={{ height: 40 }}>
            {loading ? t('forgotPassword.submitting') : t('forgotPassword.submit')}
          </Button>
          <div style={{ marginTop: 12, textAlign: 'right' }}>
            <Link to="/login">{t('forgotPassword.switchLoginPage')}</Link>
          </div>
        </Form.Item>
      </Form>
    </AuthPageShell>
  );
}
