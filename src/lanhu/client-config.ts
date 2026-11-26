import type { CreateClientConfig } from '../api/client.gen';
import { createCachedFetch } from '../utils/cache';

const cookie: string | undefined = process.env.LANHU_COOKIE;

/** 全局 GET 响应缓存：所有 SDK 函数（含 DDS）自动生效，无需逐个包装 */
const cachedFetch = createCachedFetch();

/**
 * 官方 Runtime API 入口：client.gen.ts 初始化 client 前调用。
 * 只放「与具体请求无关」的静态配置，鉴权通过 auth 回调实现。
 */
export const createClientConfig: CreateClientConfig = (config) => ({
  ...config,
  baseUrl: 'https://lanhuapp.com',
  fetch: cachedFetch,
  headers: {
    Accept: 'application/json, text/plain, */*',
    Referer: 'https://lanhuapp.com/web/',
    'request-from': 'web',
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
  },
  auth: () => {
    if (!cookie) {
      throw new Error('未配置蓝湖 Cookie，请设置 LANHU_COOKIE 环境变量');
    }
    // spec 中 LanhuSessionCookie 为 apiKey + in:header + name:Cookie，
    // 因此这里返回「整串 Cookie」即可，client 会写入 Cookie 请求头
    return cookie;
  },
});
