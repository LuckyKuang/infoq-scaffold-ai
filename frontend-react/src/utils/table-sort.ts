import type { SorterResult, SortOrder } from 'antd/es/table/interface';

type SortQuery = { orderByColumn?: string; isAsc?: string };

/** 由后端排序的列：第一次点击表头按降序排列，之后在升序和降序之间切换。 */
export const sortableBy = (column: string, { orderByColumn, isAsc }: SortQuery) => ({
  sorter: true,
  sortDirections: ['descend', 'ascend', 'descend'] as SortOrder[],
  sortOrder: orderByColumn === column ? (isAsc === 'ascending' ? ('ascend' as const) : ('descend' as const)) : null
});

/** 点击表头后的查询条件，从第一页开始。 */
export const sortedBy = <T>(sorter: SorterResult<T> | SorterResult<T>[]) => {
  const { field, order } = sorter as SorterResult<T>;
  return { pageNum: 1, orderByColumn: String(field), isAsc: order === 'ascend' ? 'ascending' : 'descending' };
};
