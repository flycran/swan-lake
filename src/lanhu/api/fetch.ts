/**
 * 远程 JSON 抓取。
 */
import type { Options } from '../../api';
import { client } from '../../api/client.gen';
import type { CodeMetadataNode } from '../codegen/model';
import type { AxurePageMapping } from '../document/axure/model';
import type { AxureProjectMapping } from '../document/axure/project';

/** 蓝湖文件 CDN：Axure 资源与页面 mapping 都从这里按 md5 取 */
export const AXURE_CDN = 'https://axure-file.lanhuapp.com';

export interface DesignSourceUnknown {
  meta: unknown;
}

/** 抓取完整 URL 下的 JSON；query 原样保留，兼容签名 URL。失败直接抛错。 */
const fetchJson = async <TData>(
  jsonUrl: string,
  options?: Options<{ url: string }, true>,
): Promise<TData> => {
  const { origin, pathname, search } = new URL(jsonUrl);
  const { data } = await (options?.client ?? client).get<TData, unknown, true>({
    security: [{ name: 'Cookie', type: 'apiKey' }],
    url: `${pathname}${search}`,
    baseUrl: origin,
    parseAs: 'json',
    throwOnError: true,
    ...options,
  });
  // client.get 的 RequestResult 会把对象型 TData 映射成其属性联合，这里按原始载荷类型返回
  return data as TData;
};

/** 入参为签名 URL 完整地址；走全局 client，复用其请求头与 Cookie。 */
export const fetchDesignSource = (
  jsonUrl: string,
  options?: Options<{ url: string }, true>,
): Promise<DesignSourceUnknown> => fetchJson<DesignSourceUnknown>(jsonUrl, options);

/** 抓取 Axure 工程 mapping（`versions[].json_url` 指向的文档） */
export const fetchAxureMapping = (
  url: string,
  options?: Options<{ url: string }, true>,
): Promise<AxureProjectMapping> => fetchJson<AxureProjectMapping>(url, options);

/** 按 `mapping_md5` 抓取 Axure 页面 mapping，固定走 CDN */
export const fetchAxurePageMapping = async (
  mappingMd5: string,
  options?: Options<{ url: string }, true>,
): Promise<AxurePageMapping> => {
  const { data } = await (options?.client ?? client).get<AxurePageMapping, unknown, true>({
    security: [{ name: 'Cookie', type: 'apiKey' }],
    url: `/${mappingMd5}`,
    baseUrl: AXURE_CDN,
    parseAs: 'json',
    throwOnError: true,
    ...options,
  });
  return data;
};

/** 抓取 code 元数据；入参为 `store_schema_revise.data_resource_url`。 */
export const fetchCodeMetadata = (
  url: string,
  options?: Options<{ url: string }, true>,
): Promise<CodeMetadataNode> => fetchJson<CodeMetadataNode>(url, options);
