/**
 * 远程 JSON 抓取。
 */
import type { FetchDesignJsonData, FetchDesignJsonResponses, Options } from '../../api';
import type { RequestResult } from '../../api/client';
import { client } from '../../api/client.gen';
import type { CodeMetadataNode } from '../codegen/model';
import type { AxurePageMapping } from '../document/axure/model';
import type { AxureProjectMapping } from '../document/axure/project';

/** 蓝湖文件 CDN：Axure 资源与页面 mapping 都从这里按 md5 取 */
export const AXURE_CDN = 'https://axure-file.lanhuapp.com';

export interface DesignSourceUnknown {
  meta: unknown;
}

/**
 * 抓取完整 URL 下的 JSON；query 原样保留，兼容签名 URL。
 */
const fetchJson = <TData, TDataShape extends { url: string }, ThrowOnError extends boolean = false>(
  jsonUrl: string,
  options?: Options<TDataShape, ThrowOnError>,
): RequestResult<TData, unknown, ThrowOnError> => {
  const { origin, pathname, search } = new URL(jsonUrl);
  return (options?.client ?? client).get<TData, unknown, ThrowOnError>({
    security: [{ name: 'Cookie', type: 'apiKey' }],
    url: `${pathname}${search}`,
    baseUrl: origin,
    parseAs: 'json',
    ...options,
  });
};

/**
 * 入参为签名 URL 完整地址；走全局 client，复用其请求头、Cookie 与 GET 缓存。
 */
export const fetchDesignSource = <ThrowOnError extends boolean = false>(
  jsonUrl: string,
  options?: Options<FetchDesignJsonData, ThrowOnError>,
): RequestResult<DesignSourceUnknown, unknown, ThrowOnError> =>
  fetchJson<DesignSourceUnknown, FetchDesignJsonData, ThrowOnError>(jsonUrl, options);

/** 抓取 Axure 工程 mapping（`versions[].json_url` 指向的文档） */
export const fetchAxureMapping = <ThrowOnError extends boolean = false>(
  url: string,
  options?: Options<{ url: string }, ThrowOnError>,
): RequestResult<AxureProjectMapping, unknown, ThrowOnError> =>
  fetchJson<AxureProjectMapping, { url: string }, ThrowOnError>(url, options);

/** 按 `mapping_md5` 抓取 Axure 页面 mapping，固定走 CDN */
export const fetchAxurePageMapping = <ThrowOnError extends boolean = false>(
  mappingMd5: string,
  options?: Options<{ url: string }, ThrowOnError>,
): RequestResult<AxurePageMapping, unknown, ThrowOnError> =>
  (options?.client ?? client).get<AxurePageMapping, unknown, ThrowOnError>({
    security: [{ name: 'Cookie', type: 'apiKey' }],
    url: `/${mappingMd5}`,
    baseUrl: AXURE_CDN,
    parseAs: 'json',
    ...options,
  });

/**
 * 抓取 code 元数据；入参为 `store_schema_revise.data_resource_url`。
 */
export const fetchCodeMetadata = <ThrowOnError extends boolean = false>(
  url: string,
  options?: Options<{ url: string }, ThrowOnError>,
): RequestResult<CodeMetadataNode, unknown, ThrowOnError> =>
  fetchJson<CodeMetadataNode, { url: string }, ThrowOnError>(url, options);
