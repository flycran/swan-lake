import { beforeEach } from 'vitest';
import { queryClient } from './lanhu/api/query-client';

// QueryClient 是模块级单例：清掉上个用例的缓存，避免 mock 数据串用
beforeEach(() => {
  queryClient.clear();
});
