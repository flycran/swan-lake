import { AsyncLocalStorage } from 'node:async_hooks';
import type { CreateClientConfig } from '../../api/client.gen';
import { createCachedFetch } from '../../utils/cache';

const LANHU_BASE_URL = 'https://lanhuapp.com';
const DDS_BASE_URL = new URL('https://dds.lanhuapp.com');

/** --no-cookie 模式下客户端在请求头里携带蓝湖 Cookie 使用的 header 名 */
export const LANHU_COOKIE_HEADER = 'X-Lanhu-Cookie';

/** 当前请求携带的蓝湖 Cookie；按请求隔离，避免并发串号 */
const requestCookie = new AsyncLocalStorage<string | undefined>();

/** 是否处于 --no-cookie 模式：缺 Cookie 时报错提示客户端在请求头中提供 */
let headerCookieMode = false;

/** 设置是否处于 --no-cookie 模式（CLI 启动前调用） */
export function configureHeaderCookieMode(enabled: boolean): void {
  headerCookieMode = enabled;
}

/** 在请求上下文中执行，本次请求的 Cookie 优先于 LANHU_COOKIE 环境变量 */
export function runWithRequestCookie<T>(cookie: string | undefined, fn: () => T): T {
  return requestCookie.run(cookie, fn);
}

/** 全局响应缓存：所有 SDK 函数（含 DDS）自动生效，无需逐个包装 */
let cachedFetch = createCachedFetch();

/** 设置全局响应缓存 TTL（毫秒），0 表示禁用缓存；由 CLI --cache-ttl 在服务启动前调用 */
export function configureCacheTtl(ttlMs: number): void {
  cachedFetch = createCachedFetch({ ttlMs });
}

/** DDS 接口在主站契约中以 /api/dds/ 前缀区分，传输时才改写到独立域名 */
export function routeDdsRequest(request: Request): Request {
  const url = new URL(request.url);
  if (url.origin !== LANHU_BASE_URL || !url.pathname.startsWith('/api/dds/')) {
    return request;
  }

  url.protocol = DDS_BASE_URL.protocol;
  url.host = DDS_BASE_URL.host;
  return new Request(url, request);
}

/**
 * 官方 Runtime API 入口：client.gen.ts 初始化 client 前调用。
 * 只放「与具体请求无关」的静态配置，鉴权通过 auth 回调实现。
 */
export const createClientConfig: CreateClientConfig = (config) => ({
  ...config,
  baseUrl: LANHU_BASE_URL,
  // gen 文件的 fetch 标注为 typeof fetch（bun 类型下要求静态 preconnect）；
  // 运行时只做调用，cast 为调用形态别名，且 gen:api 再生成时不可改动 gen 文件
  fetch: ((input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    return cachedFetch(routeDdsRequest(request));
  }) as typeof fetch,
  headers: {
    Accept: 'application/json, text/plain, */*',
    Referer: 'https://lanhuapp.com/web/',
    'request-from': 'web',
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
  },
  auth: () => {
    const cookie = requestCookie.getStore() ?? process.env.LANHU_COOKIE;
    if (!cookie) {
      throw new Error(
        headerCookieMode
          ? `未提供蓝湖 Cookie：请在 MCP 客户端的请求头中添加 ${LANHU_COOKIE_HEADER}（值为蓝湖登录 Cookie）`
          : '未配置蓝湖 Cookie，请设置 LANHU_COOKIE 环境变量',
      );
    }
    // spec 中 LanhuSessionCookie 为 apiKey + in:header + name:Cookie，
    // 因此这里返回「整串 Cookie」即可，client 会写入 Cookie 请求头
    return cookie;
  },
});
