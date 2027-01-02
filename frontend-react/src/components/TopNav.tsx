import { Dropdown, Menu, theme } from 'antd';
import { MoreOutlined } from '@ant-design/icons';
import type { AppRoute } from '@/types/router';
import MenuIcon from '@/components/MenuIcon';

/** 直接显示的数量，其余收进更多菜单。 */
const VISIBLE_COUNT = 8;

type TopNavProps = {
  menus: AppRoute[];
  activePath?: string;
  onSelect: (path: string) => void;
};

/** 顶部显示的一级菜单。 */
export default function TopNav({ menus, activePath = '', onSelect }: TopNavProps) {
  const {
    token: { colorText, colorTextSecondary }
  } = theme.useToken();
  const items = menus.map((menu) => ({
    key: menu.path,
    label: (
      <span style={{ color: colorText, display: 'inline-flex', alignItems: 'center' }}>
        <MenuIcon iconClass={menu.meta?.icon} />
        {menu.meta?.title}
      </span>
    )
  }));
  const onClick = ({ key }: { key: string }) => onSelect(key);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
      <Menu
        mode="horizontal"
        selectedKeys={[activePath]}
        overflowedIndicator={null}
        items={items.slice(0, VISIBLE_COUNT)}
        style={{ background: 'transparent', borderBottom: 'none', minWidth: 0 }}
        onClick={onClick}
      />
      {items.length > VISIBLE_COUNT && (
        <Dropdown menu={{ items: items.slice(VISIBLE_COUNT), onClick }} trigger={['click']}>
          <button
            type="button"
            aria-label="更多菜单"
            style={{ border: 0, background: 'transparent', cursor: 'pointer', color: colorTextSecondary, fontSize: 16 }}
          >
            <MoreOutlined />
          </button>
        </Dropdown>
      )}
    </div>
  );
}
