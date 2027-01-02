import { Button, Dropdown, Space, Tooltip } from 'antd';
import { AppstoreOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';

export type ToolbarColumn = {
  key: string;
  label: string;
  visible: boolean;
};

type RightToolbarProps = {
  showSearch: boolean;
  onShowSearchChange: (value: boolean) => void;
  onQueryTable: () => void;
  /** 可以选择是否显示的列；不需要时不传。 */
  columns?: ToolbarColumn[];
  onColumnsChange?: (columns: ToolbarColumn[]) => void;
};

export default function RightToolbar({ showSearch, onShowSearchChange, onQueryTable, columns, onColumnsChange }: RightToolbarProps) {
  const updateColumns = ({ selectedKeys }: { selectedKeys: string[] }) =>
    onColumnsChange?.(columns!.map((column) => ({ ...column, visible: selectedKeys.includes(column.key) })));

  return (
    <Space className="right-toolbar-actions" size={8}>
      <Tooltip title={showSearch ? '隐藏搜索' : '显示搜索'}>
        <Button shape="circle" icon={<SearchOutlined />} onClick={() => onShowSearchChange(!showSearch)} />
      </Tooltip>
      <Tooltip title="刷新">
        <Button shape="circle" icon={<ReloadOutlined />} onClick={onQueryTable} />
      </Tooltip>
      {columns && (
        <Tooltip title="显示/隐藏列">
          <Dropdown
            menu={{
              items: columns.map(({ key, label }) => ({ key, label })),
              selectable: true,
              multiple: true,
              selectedKeys: columns.filter((column) => column.visible).map((column) => column.key),
              onSelect: updateColumns,
              onDeselect: updateColumns
            }}
            trigger={['click']}
          >
            <Button shape="circle" icon={<AppstoreOutlined />} />
          </Dropdown>
        </Tooltip>
      )}
    </Space>
  );
}
