import { runtimeConfig } from '@/config/runtime';
import { App, Button, Form, Input } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { checkInviteCode, getCodeImg, register as registerApi, sendEmailCode } from '@/api/login';
import type { RegisterForm } from '@/api/types';
import AuthPageShell from '@/components/AuthPageShell';
import CaptchaField from '@/components/CaptchaField';
import SvgIcon from '@/components/SvgIcon';
import { useTranslation } from 'react-i18next';

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

export default function RegisterPage() {
  const [form] = Form.useForm<RegisterForm>();
  const [loading, setLoading] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [captchaEnabled, setCaptchaEnabled] = useState(true);
  const [codeUrl, setCodeUrl] = useState('');
  const [inviteRegisterEnabled, setInviteRegisterEnabled] = useState(false);
  const [inviteCodeValid, setInviteCodeValid] = useState(false);
  // 离开输入框和提交共用同一次查询；修改邀请码后，旧查询的结果不再有效
  const inviteCheck = useRef<Promise<boolean> | undefined>(undefined);
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { message } = App.useApp();
  const { title } = runtimeConfig;
  const authIconStyle = { color: '#bfbfbf' };

  const resetInviteCheck = () => {
    inviteCheck.current = undefined;
    setInviteCodeValid(false);
  };

  const getCode = useCallback(async () => {
    try {
      const { data } = await getCodeImg();
      if (!data.registerEnabled || !data.mailEnabled) {
        navigate('/login', { replace: true });
        return;
      }
      setInviteRegisterEnabled(data.inviteRegisterEnabled === true);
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
    countdown > 0 ? t('register.countdown', { seconds: countdown }) : sendingCode ? t('register.sendingCode') : t('register.sendCode');

  const checkInvite = (inviteCode: string) => {
    if (inviteCheck.current) {
      return inviteCheck.current;
    }
    const finish = (valid: boolean) => {
      if (inviteCheck.current !== pending) {
        return false;
      }
      setInviteCodeValid(valid);
      if (!valid) {
        // 再次离开输入框时重新查询
        inviteCheck.current = undefined;
      }
      return valid;
    };
    const pending: Promise<boolean> = checkInviteCode(inviteCode).then(
      () => finish(true),
      () => finish(false)
    );
    inviteCheck.current = pending;
    return pending;
  };

  const handleSendCode = async () => {
    try {
      await form.validateFields(captchaEnabled ? ['email', 'code'] : ['email']);
    } catch {
      return;
    }

    const values = form.getFieldsValue(['inviteCode', 'email', 'code', 'uuid']);
    setSendingCode(true);
    try {
      await sendEmailCode({
        inviteCode: values.inviteCode,
        email: values.email,
        scene: 'register',
        code: values.code,
        uuid: values.uuid
      });
      message.success(t('register.codeSent'));
      setCountdown(60);
    } finally {
      setSendingCode(false);
      if (captchaEnabled) {
        await replaceCode();
      }
    }
  };

  const onFinish = async ({ email, emailCode, inviteCode, username, password, code, uuid }: RegisterForm) => {
    setLoading(true);
    try {
      await registerApi({ email, emailCode, inviteCode, username, password, code, uuid });
      message.success(t('register.registerSuccess', { username }));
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

        {inviteRegisterEnabled && (
          <Form.Item
            name="inviteCode"
            style={{ marginBottom: 22 }}
            normalize={(value: string) => value.trim()}
            validateTrigger="onBlur"
            rules={[
              { required: true, message: t('register.rule.inviteCode.required') },
              {
                validator: async (_, value) => {
                  if (value && !(await checkInvite(value))) {
                    throw new Error(t('register.rule.inviteCode.invalid'));
                  }
                }
              }
            ]}
          >
            <Input
              size="large"
              autoComplete="off"
              placeholder={t('register.inviteCode')}
              prefix={<SvgIcon iconClass="password" size={14} style={authIconStyle} />}
              onChange={resetInviteCheck}
            />
          </Form.Item>
        )}

        <Form.Item
          name="email"
          style={{ marginBottom: 22 }}
          rules={[
            { required: true, message: t('register.rule.email.required') },
            { type: 'email', message: t('register.rule.email.invalid') }
          ]}
        >
          <Input
            size="large"
            maxLength={50}
            autoComplete="email"
            placeholder={t('register.email')}
            prefix={<SvgIcon iconClass="email" size={14} style={authIconStyle} />}
          />
        </Form.Item>

        <div style={{ width: '100%', display: 'grid', gridTemplateColumns: '1fr 132px', gap: 12, marginBottom: 22 }}>
          <Form.Item name="emailCode" style={{ marginBottom: 0 }} rules={[{ required: true, message: t('register.rule.emailCode.required') }]}>
            <Input
              size="large"
              autoComplete="one-time-code"
              placeholder={t('register.emailCode')}
              prefix={<SvgIcon iconClass="validCode" size={14} style={authIconStyle} />}
            />
          </Form.Item>
          <Button size="large" loading={sendingCode} disabled={countdown > 0 || (inviteRegisterEnabled && !inviteCodeValid)} onClick={handleSendCode}>
            {countdownText}
          </Button>
        </div>

        {captchaEnabled && <CaptchaField image={codeUrl} onRefresh={getCode} />}

        <Form.Item
          name="username"
          style={{ marginBottom: 22 }}
          rules={[
            { required: true, message: t('register.rule.username.required') },
            { min: 2, max: 30, message: t('register.rule.username.length', { min: 2, max: 30 }) }
          ]}
        >
          <Input
            size="large"
            autoComplete="username"
            placeholder={t('register.username')}
            prefix={<SvgIcon iconClass="user" size={14} style={authIconStyle} />}
          />
        </Form.Item>

        <Form.Item
          name="password"
          style={{ marginBottom: 22 }}
          rules={[
            { required: true, message: t('register.rule.password.required') },
            { min: 8, max: 30, message: t('register.rule.password.length', { min: 8, max: 30 }) },
            { pattern: PASSWORD_REGEX, message: t('register.rule.password.pattern') }
          ]}
        >
          <Input.Password
            size="large"
            autoComplete="new-password"
            placeholder={t('register.password')}
            prefix={<SvgIcon iconClass="password" size={14} style={authIconStyle} />}
            visibilityToggle={false}
          />
        </Form.Item>

        <Form.Item
          name="confirmPassword"
          dependencies={['password']}
          style={{ marginBottom: 22 }}
          rules={[
            { required: true, message: t('register.rule.confirmPassword.required') },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue('password') === value) {
                  return Promise.resolve();
                }
                return Promise.reject(new Error(t('register.rule.confirmPassword.equalToPassword')));
              }
            })
          ]}
        >
          <Input.Password
            size="large"
            autoComplete="new-password"
            placeholder={t('register.confirmPassword')}
            prefix={<SvgIcon iconClass="password" size={14} style={authIconStyle} />}
            visibilityToggle={false}
          />
        </Form.Item>

        <Form.Item style={{ marginBottom: 0 }}>
          <Button type="primary" htmlType="submit" loading={loading} block size="large" style={{ height: 40 }}>
            {loading ? t('register.registering') : t('register.register')}
          </Button>
          <div style={{ marginTop: 12, textAlign: 'right' }}>
            <Link to="/login">{t('register.switchLoginPage')}</Link>
          </div>
        </Form.Item>
      </Form>
    </AuthPageShell>
  );
}
