import { tmpdir } from 'node:os';
import path from 'node:path';
import { getHttpBaseUrl } from '../../tool-result';
import { TEMP_NAMESPACE } from '../../utils/assetOutput';

/** 资源缓存目录：Axure 页面资源 */
export function documentStoreDir(): string {
  return path.join(tmpdir(), TEMP_NAMESPACE, 'axure-file');
}

/** 文档资源在 HTTP 模式下的路由前缀，与 /files 一样由 HTTP server 静态托管 */
export const DOCUMENT_HTTP_ROUTE = '/axure';

/** 文档缓存文件对外的访问地址：HTTP 模式是下载 URL，stdio 模式是本地路径 */
export function documentFileLocation(filePath: string): string {
  const base = getHttpBaseUrl();
  return base ? `${base}${DOCUMENT_HTTP_ROUTE}/${path.basename(filePath)}` : filePath;
}
