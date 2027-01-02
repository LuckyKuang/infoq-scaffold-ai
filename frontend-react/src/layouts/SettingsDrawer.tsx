import type { CSSProperties } from 'react';
import { CheckOutlined } from '@ant-design/icons';
import { Button, ColorPicker, Divider, Drawer, Switch, Typography, theme as antdTheme } from 'antd';
import { useTranslation } from 'react-i18next';
import darkPreview from '@/assets/images/dark.svg';
import lightPreview from '@/assets/images/light.svg';
import { SideThemeEnum } from '@/enums/SideThemeEnum';
import { defaultLayoutSettings, useSettingsStore } from '@/store/modules/settings';
import modal from '@/utils/modal';

type SettingsDrawerProps = {
  open: boolean;
  onClose: () => void;
};

const presetColors = ['#1F6FD0', '#ff4500', '#ff8c00', '#ffd700', '#90ee90', '#00ced1', '#1e90ff', '#c71585'];

export default function SettingsDrawer({ open, onClose }: SettingsDrawerProps) {
  const { t } = useTranslation();
  const settings = useSettingsStore();
  const { update } = settings;
  const {
    token: { colorPrimary, colorBorderSecondary }
  } = antdTheme.useToken();

  const rowStyle = {
    padding: '12px 0',
    fontSize: 14,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between'
  } satisfies CSSProperties;

  const previewOptions = [
    {
      value: SideThemeEnum.DARK,
      label: t('settings.themeDark'),
      image: darkPreview
    },
    {
      value: SideThemeEnum.LIGHT,
      label: t('settings.themeLight'),
      image: lightPreview
    }
  ];

  return (
    <Drawer title={null} placement="right" size={300} closable={false} open={open} onClose={onClose}>
      <div style={{ display: 'flex', minHeight: '100%', flexDirection: 'column' }}>
        <div>
          <Typography.Title level={5} style={{ marginBottom: 12 }}>
            {t('settings.appearanceTitle')}
          </Typography.Title>

          <div style={{ display: 'flex', gap: 16, marginTop: 10, marginBottom: 20 }}>
            {previewOptions.map((option) => {
              const selected = settings.sideTheme === option.value;
              return (
                <div
                  key={option.value}
                  onClick={() => update({ sideTheme: option.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      update({ sideTheme: option.value });
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  style={{
                    position: 'relative',
                    cursor: 'pointer',
                    borderRadius: 4,
                    border: `1px solid ${selected ? colorPrimary : colorBorderSecondary}`,
                    padding: 4
                  }}
                >
                  <img src={option.image} alt={option.label} style={{ width: 48, height: 48, display: 'block' }} />
                  {selected ? (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: colorPrimary,
                        fontSize: 18,
                        fontWeight: 700
                      }}
                    >
                      <CheckOutlined />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div style={rowStyle}>
            <span>{t('settings.themeColor')}</span>
            <ColorPicker
              value={settings.theme}
              disabledAlpha
              showText={false}
              format="hex"
              presets={[
                {
                  label: t('settings.themeColor'),
                  colors: presetColors
                }
              ]}
              onChange={(value) => update({ theme: value.toHexString().toUpperCase() })}
            />
          </div>

          <div style={rowStyle}>
            <span>{t('settings.darkMode')}</span>
            <Switch checked={settings.dark} onChange={(dark) => update({ dark })} />
          </div>

          <Divider style={{ margin: '16px 0' }} />

          <Typography.Title level={5} style={{ marginBottom: 12 }}>
            {t('settings.layoutTitle')}
          </Typography.Title>

          <div style={rowStyle}>
            <span>{t('settings.topNav')}</span>
            <Switch checked={settings.topNav} onChange={(topNav) => update({ topNav })} />
          </div>
          <div style={rowStyle}>
            <span>{t('settings.tagsView')}</span>
            <Switch checked={settings.tagsView} onChange={(tagsView) => update({ tagsView })} />
          </div>
          <div style={rowStyle}>
            <span>{t('settings.tagsIcon')}</span>
            <Switch checked={settings.tagsIcon} disabled={!settings.tagsView} onChange={(tagsIcon) => update({ tagsIcon })} />
          </div>
          <div style={rowStyle}>
            <span>{t('settings.fixedHeader')}</span>
            <Switch checked={settings.fixedHeader} onChange={(fixedHeader) => update({ fixedHeader })} />
          </div>
          <div style={rowStyle}>
            <span>{t('settings.sidebarLogo')}</span>
            <Switch checked={settings.sidebarLogo} onChange={(sidebarLogo) => update({ sidebarLogo })} />
          </div>
          <div style={rowStyle}>
            <span>{t('settings.dynamicTitle')}</span>
            <Switch checked={settings.dynamicTitle} onChange={(dynamicTitle) => update({ dynamicTitle })} />
          </div>
        </div>

        <Divider style={{ margin: '16px 0' }} />

        <div style={{ display: 'flex', gap: 12 }}>
          <Button
            type="primary"
            onClick={() => {
              modal.msgSuccess(t('settings.saved'));
            }}
          >
            {t('settings.save')}
          </Button>
          <Button
            onClick={() => {
              update(defaultLayoutSettings);
              modal.msgSuccess(t('settings.resetDone'));
            }}
          >
            {t('settings.reset')}
          </Button>
        </div>
      </div>
    </Drawer>
  );
}
