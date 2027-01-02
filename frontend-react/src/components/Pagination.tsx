import { useEffect } from 'react';
import { Pagination as AntPagination } from 'antd';

export type PaginationPayload = {
  page: number;
  limit: number;
};

type PaginationProps = {
  total: number;
  page: number;
  limit: number;
  onPageChange: (payload: PaginationPayload) => void;
};

export default function Pagination({ total, page, limit, onPageChange }: PaginationProps) {
  const lastPage = Math.max(1, Math.ceil(total / limit));
  // 删除最后一页的全部数据后，回到现有的最后一页
  useEffect(() => {
    if (page > lastPage) {
      onPageChange({ page: lastPage, limit });
    }
  }, [page, lastPage, limit, onPageChange]);

  return (
    <div className="pagination-container-react">
      <AntPagination
        current={page}
        pageSize={limit}
        total={total}
        showSizeChanger
        showQuickJumper
        pageSizeOptions={[10, 20, 30, 50]}
        showTotal={(count) => `共 ${count} 条`}
        onChange={(nextPage, nextSize) => onPageChange({ page: nextPage, limit: nextSize })}
      />
    </div>
  );
}
