import { AsyncLocalStorage } from 'node:async_hooks';
import { QueryClient, type QueryExecuteOptions } from '@tanstack/react-query';

export const DEFAULT_CACHE_TTL_MS = 10 * 60_000;

/**
 * 解析 CLI `--cache-ttl`（秒）为缓存时长（毫秒）：不传取默认 10 分钟，0 表示禁用缓存。
 * 只接受非负整数秒。
 */
export function parseCacheTtlMs(raw: string | number | undefined): number {
  if (raw === undefined) return DEFAULT_CACHE_TTL_MS;
  const text = String(raw).trim();
  const seconds = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(seconds * 1000)) {
    throw new Error(`无效的 --cache-ttl：${raw}，需要非负整数秒（0 表示禁用缓存）`);
  }
  return seconds * 1000;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: DEFAULT_CACHE_TTL_MS, gcTime: DEFAULT_CACHE_TTL_MS },
  },
});

/** 设置缓存时长（毫秒），0 表示禁用缓存；由 CLI --cache-ttl 在服务启动前调用 */
export function configureCacheTtl(ttlMs: number): void {
  queryClient.setDefaultOptions({ queries: { staleTime: ttlMs, gcTime: ttlMs } });
}

/** 当前调用是否跳过缓存读取；用 AsyncLocalStorage 按调用隔离，并发调用互不影响 */
const skipCacheRead = new AsyncLocalStorage<true>();

/** 在 fn 执行期间跳过缓存读取：请求照常回源，成功后仍写入缓存刷新旧条目。 */
export function runWithoutCacheRead<T>(fn: () => T): T {
  return skipCacheRead.run(true, fn);
}

/**
 * 读取接口数据：返回解包后的响应信封，失败抛错。
 * 新鲜缓存直接返回；no_cache 调用（runWithoutCacheRead）回源并刷新缓存。
 */
export async function read<TQueryFnData, TError, TData, TQueryKey extends readonly unknown[]>(
  options: QueryExecuteOptions<TQueryFnData, TError, TData, TQueryFnData, TQueryKey>,
): Promise<TData> {
  try {
    return await queryClient.query(
      skipCacheRead.getStore() ? { ...options, staleTime: 0 } : options,
    );
  } catch (error) {
    // HTTP 错误体是解析后的 JSON（普通对象），统一转成带可读 message 的 Error
    throw error instanceof Error ? error : new Error(describeError(error));
  }
}

/** 错误转可读文案：Error 取 message，HTTP 错误体形如 `{code, msg}` 时取 code 与 msg。 */
function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>;
    const code = record.code === undefined ? '' : String(record.code);
    const msg = typeof record.msg === 'string' ? record.msg : '';
    if (code || msg) return [code, msg].filter(Boolean).join(' ');
  }
  return String(error);
}

/** 让指定 operation 的读缓存失效（匹配生成 queryKey 里的 _id） */
export function invalidateOperations(operationIds: readonly string[]): void {
  for (const operationId of operationIds) {
    void queryClient.invalidateQueries({ queryKey: [{ _id: operationId }] });
  }
}
