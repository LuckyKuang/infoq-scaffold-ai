import { Form, Input } from 'antd';
import { useTranslation } from 'react-i18next';
import SvgIcon from '@/components/SvgIcon';

type CaptchaFieldProps = {
  /** 图片地址；尚未取得时为空，仍可点击重新获取。 */
  image: string;
  onRefresh: () => void;
};

/** 登录、注册和找回密码共用的图形验证码：输入框和可点击刷新的图片。 */
export default function CaptchaField({ image, onRefresh }: CaptchaFieldProps) {
  const { t } = useTranslation();

  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 25 }}>
      <Form.Item name="code" rules={[{ required: true, message: t('login.rule.code.required') }]} style={{ width: '63%', marginBottom: 0 }}>
        <Input
          size="large"
          placeholder={t('login.code')}
          autoComplete="off"
          prefix={<SvgIcon iconClass="validCode" size={14} style={{ color: '#bfbfbf' }} />}
        />
      </Form.Item>
      <button
        type="button"
        onClick={onRefresh}
        aria-label={t('login.refreshCode')}
        style={{ width: '33%', height: 40, padding: '0 0 0 12px', border: 0, color: 'inherit', background: 'transparent', cursor: 'pointer' }}
      >
        {image ? <img src={image} alt={t('login.code')} style={{ width: '100%', height: '100%', display: 'block' }} /> : t('login.refreshCode')}
      </button>
    </div>
  );
}
