import type { CreateClientConfig } from '../../api/client.gen';

const LANHU_BASE_URL = 'https://lanhuapp.com';
const DDS_BASE_URL = new URL('https://dds.lanhuapp.com');
const cookie: string | undefined = process.env.LANHU_COOKIE;

/** 蓝湖业务封套的失败响应（HTTP 200 但业务码非成功） */
export class ApiBusinessError extends Error {
  constructor(
    readonly code: string | number,
    readonly msg: string,
  ) {
    super(msg || `业务失败（code=${code}）`);
    this.name = 'ApiBusinessError';
  }
}

/** 成功业务码：/api/project/* 是字符串 "00000"，/api/comment/* 是数字 0 */
export function isBusinessSuccess(body: { code: string | number }): boolean {
  return body.code === '00000' || body.code === 0;
}

/** 蓝湖的业务封套响应：code + msg；设计源 JSON 等非封套响应没有这两个字段 */
function isEnvelope(data: unknown): data is { code: string | number; msg: string } {
  if (typeof data !== 'object' || data === null) return false;
  const record = data as Record<string, unknown>;
  return (
    typeof record.msg === 'string' &&
    (typeof record.code === 'string' || typeof record.code === 'number')
  );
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
    return globalThis.fetch(routeDdsRequest(request));
  }) as typeof fetch,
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
  // 业务失败与 HTTP 失败一样抛出：否则失败封套会被当成成功数据写进 Query 缓存
  responseValidator: async (data) => {
    if (!isEnvelope(data) || isBusinessSuccess(data)) return;
    throw new ApiBusinessError(data.code, data.msg);
  },
});
