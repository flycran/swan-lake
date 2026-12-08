import { tmpdir } from 'node:os';
import path from 'node:path';

/** 资源缓存目录：Axure 页面资源与文档源文件共用 */
export function documentStoreDir(): string {
  return path.join(tmpdir(), 'swan-lake', 'axure-file');
}
