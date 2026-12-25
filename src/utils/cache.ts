import { AsyncLocalStorage } from 'node:async_hooks';
import QuickLRU from 'quick-lru';

/** fetch 的调用签名；bun 类型下的 typeof fetch 额外要求静态 preconnect，这里只约束调用形态 */
type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** 带缓存管理的 fetch：除调用外还能让指定路径的缓存条目失效 */
export type CachedFetch = FetchLike & {
  /** 删除 URL pathname 命中给定路径的缓存条目 */
  invalidatePaths(paths: readonly string[]): void;
};

export const DEFAULT_CACHE_TTL_MS = 10 * 60_000;
export const DEFAULT_CACHE_MAX_ENTRIES = 200;
/** 不缓存过大的响应，避免设计大 JSON 撑爆内存 */
export const DEFAULT_MAX_RESPONSE_BYTES = 1 * 1024 * 1024;

/**
 * 解析 CLI `--cache-ttl`（秒）为 createCachedFetch 的 ttlMs：不传取默认 10 分钟，0 表示禁用缓存。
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

/** 读型 POST 白名单：这些 pathname 的 POST 与 GET 一样参与缓存 */
export const READONLY_POST_PATHS: ReadonlySet<string> = new Set([
  '/workbench/api/workbench/abstractfile/list',
  '/api/comment/v1/anchor/multi',
  '/api/comment/v1/comment/multi',
  '/api/comment/v1/comment/resource/multi',
]);

/** 当前调用是否跳过缓存读取；用 AsyncLocalStorage 按调用隔离，并发调用互不影响 */
const skipCacheRead = new AsyncLocalStorage<true>();

/**
 * 在 fn 执行期间跳过缓存读取：请求照常发往上游，成功响应仍写入缓存刷新旧条目。
 */
export function runWithoutCacheRead<T>(fn: () => T): T {
  return skipCacheRead.run(true, fn);
}

export interface CachedFetchOptions {
  ttlMs?: number;
  maxEntries?: number;
  maxResponseBytes?: number;
  /** 参与缓存 key 的请求头，用于隔离不同账号 */
  varyHeaders?: readonly string[];
  /** 自定义底层 fetch，便于测试或替换实现 */
  fetch?: FetchLike;
}

interface CachedResponse {
  body: ArrayBuffer;
  status: number;
  statusText: string;
  headers: [string, string][];
}

/**
 * 在 fetch 层缓存 GET 和只读 POST 响应。
 * 只读 POST 的缓存 key 包含请求体原文，同 URL 不同 body 互不影响。
 * 被 runWithoutCacheRead 包裹的调用跳过缓存读取，成功响应仍会写入缓存。
 * ttlMs 为 0 表示禁用缓存：不读也不写。
 */
export function createCachedFetch(options: CachedFetchOptions = {}): CachedFetch {
  const doFetch = options.fetch ?? globalThis.fetch;
  const ttlMs = options.ttlMs ?? DEFAULT_CACHE_TTL_MS;
  const cache =
    ttlMs === 0
      ? undefined
      : new QuickLRU<string, CachedResponse>({
          maxSize: options.maxEntries ?? DEFAULT_CACHE_MAX_ENTRIES,
          maxAge: ttlMs,
        });
  const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const varyHeaders = (options.varyHeaders ?? ['cookie', 'authorization']).map((name) =>
    name.toLowerCase(),
  );

  const cachedFetch = (async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);

    if (!cache) {
      return doFetch(request);
    }

    const isPost = request.method === 'POST';
    // GET 全部缓存，POST 只缓存白名单内的读接口
    if (
      request.method !== 'GET' &&
      !(isPost && READONLY_POST_PATHS.has(new URL(request.url).pathname))
    ) {
      return doFetch(request);
    }

    // 不同 Cookie / Authorization 视为不同缓存，避免账号串数据
    const vary = varyHeaders.map((name) => `${name}=${request.headers.get(name) ?? ''}`).join('&');
    // POST 的 body 只能读一次：clone 后读取，原始 request 的 body 仍可发给上游
    const key = isPost
      ? `${request.url}#POST#${vary}#${await request.clone().text()}`
      : `${request.url}#${vary}`;

    // no_cache 调用只跳过读取，下面的缓存写入照常进行
    const hit = skipCacheRead.getStore() ? undefined : cache.get(key);
    if (hit) {
      return new Response(hit.body, {
        status: hit.status,
        statusText: hit.statusText,
        headers: hit.headers,
      });
    }

    const response = await doFetch(request);

    // 只缓存成功的 GET / 只读 POST；204/205 无 body，构造带 body 的 Response 会抛错
    if (response.ok && response.status !== 204 && response.status !== 205) {
      const body = await response.clone().arrayBuffer();
      if (body.byteLength <= maxResponseBytes) {
        cache.set(key, {
          body,
          status: response.status,
          statusText: response.statusText,
          headers: [...response.headers],
        });
      }
    }

    return response;
  }) as CachedFetch;

  cachedFetch.invalidatePaths = (paths) => {
    if (!cache) return;
    const targets = new Set(paths);
    for (const key of cache.keys()) {
      const urlEnd = key.indexOf('#');
      const url = urlEnd === -1 ? key : key.slice(0, urlEnd);
      if (targets.has(new URL(url).pathname)) cache.delete(key);
    }
  };

  return cachedFetch;
}
