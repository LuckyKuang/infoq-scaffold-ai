import { Dropdown, Tabs, theme } from 'antd';
import type { MenuProps } from 'antd';
import { CloseCircleOutlined, CloseOutlined, LeftOutlined, ReloadOutlined, RightOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import SvgIcon from '@/components/SvgIcon';
import { useSettingsStore } from '@/store/modules/settings';
import type { TagView } from '@/store/modules/tagsView';
import { useTagsViewStore } from '@/store/modules/tagsView';

type TagsViewBarProps = {
  activePath: string;
};

export default function TagsViewBar({ activePath }: TagsViewBarProps) {
  const navigate = useNavigate();
  const visitedViews = useTagsViewStore((state) => state.visitedViews);
  const closeViews = useTagsViewStore((state) => state.closeViews);
  const refreshView = useTagsViewStore((state) => state.refreshView);
  const tagsIcon = useSettingsStore((state) => state.tagsIcon);
  const {
    token: { colorBgContainer, colorBorderSecondary }
  } = theme.useToken();

  /** 回到标签页最后访问的地址。 */
  const open = (view: TagView) => {
    if (view.path !== activePath) navigate(view.fullPath);
  };

  /** 关闭符合条件的标签页；正在查看的页面被关闭时转到 next，默认是最后一个。 */
  const close = (matches: (view: TagView, index: number) => boolean, next?: TagView) => {
    const closed = closeViews(matches);
    if (closed.some((view) => view.path === activePath)) open(next ?? useTagsViewStore.getState().visitedViews.at(-1)!);
  };
  const closeOne = (path: string) => close((view) => view.path === path);

  const menuItems = (view: TagView, index: number) => {
    const isLeft = (_view: TagView, other: number) => other < index;
    const isRight = (_view: TagView, other: number) => other > index;
    const canClose = (matches: typeof isLeft) => visitedViews.some((other, position) => !other.affix && matches(other, position));
    const items: (false | NonNullable<MenuProps['items']>[number])[] = [
      {
        key: 'refresh',
        icon: <ReloadOutlined />,
        label: '刷新页面',
        onClick: () => {
          refreshView(view.path);
          open(view);
        }
      },
      !view.affix && { key: 'current', icon: <CloseOutlined />, label: '关闭当前', onClick: () => closeOne(view.path) },
      {
        key: 'others',
        icon: <CloseCircleOutlined />,
        label: '关闭其他',
        onClick: () => {
          closeViews((other) => other.path !== view.path);
          open(view);
        }
      },
      canClose(isLeft) && { key: 'left', icon: <LeftOutlined />, label: '关闭左侧', onClick: () => close(isLeft, view) },
      canClose(isRight) && { key: 'right', icon: <RightOutlined />, label: '关闭右侧', onClick: () => close(isRight, view) },
      { key: 'all', icon: <CloseCircleOutlined />, label: '全部关闭', onClick: () => close(() => true) }
    ];
    return items.filter((item) => item !== false);
  };

  return (
    <div
      className="tags-view-container"
      data-testid="tags-view-bar"
      style={{
        border: `1px solid ${colorBorderSecondary}`,
        background: colorBgContainer,
        padding: '0 8px',
        display: 'flex',
        alignItems: 'center'
      }}
    >
      <Tabs
        className="tags-view-tabs"
        style={{ flex: 1, minWidth: 0 }}
        type="editable-card"
        hideAdd
        items={visitedViews.map((view, index) => ({
          key: view.path,
          label: (
            <Dropdown
              trigger={['contextMenu']}
              // 菜单属于标签页，不阻止时点击菜单还会切换到该标签页
              menu={{ items: menuItems(view, index), onClick: ({ domEvent }) => domEvent.stopPropagation() }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {tagsIcon && <SvgIcon iconClass={view.icon} size={14} title={view.title} />}
                <span>{view.title}</span>
              </span>
            </Dropdown>
          ),
          closable: !view.affix
        }))}
        activeKey={activePath}
        onChange={(path) => open(visitedViews.find((view) => view.path === path)!)}
        onEdit={(path) => closeOne(String(path))}
      />
    </div>
  );
}
