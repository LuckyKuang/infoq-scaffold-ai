import { AutoComplete, Button, Input, Modal, theme, Tooltip } from 'antd';
import type { InputRef } from 'antd';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AppRoute } from '@/types/router';
import { usePermissionStore } from '@/store/modules/permission';
import MenuIcon from '@/components/MenuIcon';
import SvgIcon from '@/components/SvgIcon';
import useOpenMenu from '@/hooks/useOpenMenu';

/** 可以进入的页面，名称包含各级目录。 */
const collectPages = (menus: AppRoute[], parents: string[] = []): { path: string; icon?: string; title: string }[] =>
  menus
    .filter((menu) => !menu.hidden)
    .flatMap(({ path, meta, children }) => {
      const titles = [...parents, meta?.title ?? ''];
      return children?.length ? collectPages(children, titles) : [{ path, icon: meta?.icon, title: titles.join('/') }];
    });

export default function SearchMenu() {
  const openMenu = useOpenMenu();
  const { t } = useTranslation();
  const menus = usePermissionStore((state) => state.menus);
  const inputRef = useRef<InputRef>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const {
    token: { colorText }
  } = theme.useToken();

  const options = useMemo(
    () =>
      collectPages(menus)
        .filter((item) => item.title.toLowerCase().includes(query.trim().toLowerCase()))
        .map((item) => ({
          value: item.path,
          label: (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <MenuIcon iconClass={item.icon} />
              <span>{item.title}</span>
            </div>
          )
        })),
    [menus, query]
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, [open]);

  const handleSelect = (path: string) => {
    setOpen(false);
    openMenu(path);
  };

  return (
    <>
      <Tooltip title={t('navbar.search')} open={open ? false : undefined}>
        <Button
          type="text"
          icon={<SvgIcon iconClass="search" size={18} title={t('navbar.search')} />}
          onClick={() => {
            setQuery('');
            setOpen(true);
          }}
        />
      </Tooltip>
      <Modal open={open} footer={null} onCancel={() => setOpen(false)} closable={false} centered width={620} styles={{ body: { padding: 24 } }}>
        <AutoComplete value={query} options={options} onSearch={setQuery} onSelect={handleSelect} style={{ width: '100%' }}>
          <Input
            ref={inputRef}
            size="large"
            prefix={<SvgIcon iconClass="search" size={16} style={{ color: colorText }} />}
            placeholder={t('navbar.search')}
          />
        </AutoComplete>
      </Modal>
    </>
  );
}
