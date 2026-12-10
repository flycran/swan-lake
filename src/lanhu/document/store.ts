import { tmpdir } from 'node:os';
import path from 'node:path';
import { TEMP_NAMESPACE } from '../../utils/assetOutput';

/** 资源缓存目录：Axure 页面资源 */
export function documentStoreDir(): string {
  return path.join(tmpdir(), TEMP_NAMESPACE, 'axure-file');
}
