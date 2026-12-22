/**
 * Axure 页面资源下载层。
 *
 * 输入单页 mapping，把 styles / scripts / images / html / dataJs 全部落到本地。
 * 落盘名就是 `sign_md5`（与 CDN 路径一致）；src 只留在索引里，不参与磁盘布局。
 */
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { AXURE_CDN } from '../../api/fetch';
import { fetchFileTo } from '../transfer';
import type { AxurePageMapping } from './model';

export type { AxurePageMapping } from './model';

export interface AssetRef {
  /** mapping 里的原始相对路径 */
  src: string;
  /** 绝对下载地址 */
  url: string;
  signMd5: string;
}

export interface AssetCollection {
  assets: AssetRef[];
  /** 上游 entry 不完整，无法下载的资源 */
  invalid: string[];
}

/** 展开 mapping 里的全部资源，按 src 去重（同 src 以先出现者为准） */
export function collectAssetEntries(
  mapping: AxurePageMapping,
  cdn: string = AXURE_CDN,
): AssetCollection {
  const refs = new Map<string, AssetRef>();
  const invalid: string[] = [];

  const push = (src: string | undefined, signMd5: string | undefined) => {
    if (!src || !signMd5) return;
    const normalized = src.replace(/^\/+/, '');
    if (refs.has(normalized)) return;
    refs.set(normalized, { src: normalized, url: `${cdn}/${signMd5}`, signMd5 });
  };

  for (const groupName of ['styles', 'scripts', 'images'] as const) {
    const group = mapping[groupName];
    for (const [key, entry] of Object.entries(group ?? {})) {
      if (!entry?.sign_md5) {
        invalid.push(`${groupName}["${key}"] 缺少 sign_md5`);
        continue;
      }
      push(key, entry.sign_md5);
    }
  }

  for (const [name, entry] of [
    ['html', mapping.html],
    ['dataJs', mapping.dataJs],
  ] as const) {
    if (!entry) continue;
    if (!entry.src) invalid.push(`${name}.src 缺失`);
    else if (!entry.sign_md5) invalid.push(`${name} 缺少 sign_md5`);
    else push(entry.src, entry.sign_md5);
  }

  return { assets: [...refs.values()], invalid };
}

/** 只取可下载资源，供索引/测试等不关心降级原因的调用方使用 */
export function collectAssets(mapping: AxurePageMapping, cdn: string = AXURE_CDN): AssetRef[] {
  return collectAssetEntries(mapping, cdn).assets;
}

export type ProgressEvent =
  | { type: 'done'; src: string }
  | { type: 'skip'; src: string }
  | { type: 'fail'; src: string; error: string };

export interface DownloadOptions {
  /** 落盘根目录 */
  destDir: string;
  /** 并发数 */
  concurrency?: number;
  /** 失败重试次数 */
  retries?: number;
  /** 已存在且非空时是否重新下载 */
  force?: boolean;
  /** 单请求超时（毫秒） */
  timeoutMs?: number;
  cdn?: string;
  onProgress?: (event: ProgressEvent) => void;
}

export interface DownloadStats {
  total: number;
  downloaded: number;
  skipped: number;
  invalid: string[];
  failed: { src: string; error: string }[];
}

/** sign_md5 必须是纯文件名，不允许带路径分隔符 */
function resolveStorePath(root: string, signMd5: string): string {
  if (signMd5.includes('/') || signMd5.includes('\\') || signMd5 === '..' || signMd5 === '.') {
    throw new Error(`非法 sign_md5：${signMd5}`);
  }
  return path.join(root, signMd5);
}

/** 限制并发地执行 */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await fn(items[index] as T);
    }
  });
  await Promise.all(workers);
  return results;
}

/** 下载单页 mapping 里的全部资源，保持原始相对路径 */
export async function downloadPageAssets(
  mapping: AxurePageMapping,
  options: DownloadOptions,
): Promise<DownloadStats> {
  const root = path.resolve(options.destDir);
  const { assets, invalid } = collectAssetEntries(mapping, options.cdn);
  const stats: DownloadStats = {
    total: assets.length,
    downloaded: 0,
    skipped: 0,
    invalid,
    failed: [],
  };

  await mapLimit(assets, options.concurrency ?? 6, async (asset) => {
    try {
      const dest = resolveStorePath(root, asset.signMd5);
      if (!options.force) {
        const existing = await stat(dest).catch(() => null);
        if (existing?.isFile() && existing.size > 0) {
          stats.skipped++;
          options.onProgress?.({ type: 'skip', src: asset.src });
          return;
        }
      }
      await fetchFileTo(asset.url, dest, options);
      stats.downloaded++;
      options.onProgress?.({ type: 'done', src: asset.src });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      stats.failed.push({ src: asset.src, error: message });
      options.onProgress?.({ type: 'fail', src: asset.src, error: message });
    }
  });
  return stats;
}

/** 构建路由/输出共用的 `src → sign_md5` 索引 */
export function buildAssetIndex(mapping: AxurePageMapping): Map<string, string> {
  return new Map(collectAssets(mapping).map((asset) => [asset.src, asset.signMd5]));
}
