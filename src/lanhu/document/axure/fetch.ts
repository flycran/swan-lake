/**
 * 抓取 Axure 页面 mapping。
 *
 * mapping 是页面资源清单，地址直接由 `mapping_md5` 拼在资源 CDN 根后面。
 * 返回 `unknown`，由 `parseAxurePageMapping` 收窄——上游没有公开契约。
 */
import type { Options } from '../../../api';
import type { RequestResult } from '../../../api/client';
import { client } from '../../../api/client.gen';

/** Axure 资源 CDN，html / css / js / 图片 / mapping 都在这里按 md5 取 */
export const AXURE_CDN = 'https://axure-file.lanhuapp.com';

/** CDN 上的单个文件：路径就是 md5 */
type AxureAssetData = {
  body?: never;
  headers?: Record<string, string>;
  path?: never;
  query?: never;
  url: string;
};

/** 按 md5 取 CDN 上的任意一个 Axure 文件 */
export const fetchAxureAsset = <ThrowOnError extends boolean = false>(
  signMd5: string,
  options?: Options<AxureAssetData, ThrowOnError>,
): RequestResult<unknown, unknown, ThrowOnError> =>
  (options?.client ?? client).get<unknown, unknown, ThrowOnError>({
    security: [{ name: 'Cookie', type: 'apiKey' }],
    url: `/${signMd5}`,
    baseUrl: AXURE_CDN,
    ...options,
  });

/** 按 `mapping_md5` 取单页 mapping 原文 */
export const fetchAxurePageMapping = <ThrowOnError extends boolean = false>(
  mappingMd5: string,
  options?: Options<AxureAssetData, ThrowOnError>,
): RequestResult<unknown, unknown, ThrowOnError> => fetchAxureAsset(mappingMd5, options);
