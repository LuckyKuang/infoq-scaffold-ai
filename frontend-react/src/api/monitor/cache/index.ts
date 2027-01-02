import request from '@/utils/request';
import type { ApiResponse } from '@/api/types';
import { CacheVO } from './types';

// 查询缓存详细
export function getCache() {
  return request<ApiResponse<CacheVO>>({
    url: '/monitor/cache',
    method: 'get'
  });
}
