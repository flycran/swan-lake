/**
 * 抓取设计源 JSON（`versions[].json_url` 指向的文档）。
 *
 * 返回 `unknown`：上游是无契约的私有接口，没有可供外部依赖的形状。需要读取内容的一方
 * 自行收窄（转换器读法见 design/convert.ts）。
 */
import type { FetchDesignJsonData, Options } from '../../api';
import type { RequestResult } from '../../api/client';
import { client } from '../../api/client.gen';

/**
 * 入参为签名 URL 完整地址；拆解后走全局 client，复用其请求头、Cookie 与 GET 缓存。
 * query 参与签名，必须原样带到请求上。
 */
export const fetchDesignSource = <ThrowOnError extends boolean = false>(
  jsonUrl: string,
  options?: Options<FetchDesignJsonData, ThrowOnError>,
): RequestResult<unknown, unknown, ThrowOnError> => {
  const { origin, pathname, search } = new URL(jsonUrl);
  return (options?.client ?? client).get<unknown, unknown, ThrowOnError>({
    security: [{ name: 'Cookie', type: 'apiKey' }],
    url: `${pathname}${search}`,
    baseUrl: origin,
    // json_url 契约是 JSON 文本，上游可能返回 application/octet-stream；
    // 固定按文本取回，避免 SDK 的 auto 将正文判为 Blob。
    parseAs: 'text',
    ...options,
  });
};
