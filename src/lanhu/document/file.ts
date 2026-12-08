import { stat } from 'node:fs/promises';
import path from 'node:path';
import { issueReason } from '../issue';
import { fetchFileTo, type TransferOptions } from './transfer';

/** Axure 资源 CDN，源文件也从这里取 */
export const SOURCE_CDN = 'https://axure-file.lanhuapp.com';

const EXTENSIONS: Record<string, string> = {
  pdf: '.pdf',
  word: '.docx',
  ppt: '.pptx',
  excel: '.xlsx',
};

/** 文档类型对应的扩展名；未适配的类型引导到 issue */
export function sourceFileExtension(type: string | undefined): string {
  const extension = type ? EXTENSIONS[type] : undefined;
  if (!extension) throw new Error(issueReason(`未适配的文档类型 ${type ?? '(缺失)'}`));
  return extension;
}

/** 源文件在 CDN 上的地址：只保留 pathname，统一走固定域名 */
export function sourceFileUrl(url: string): string {
  return `${SOURCE_CDN}${new URL(url).pathname}`;
}

/** 源文件名：CDN 路径末段加扩展名 */
export function sourceFileName(url: string, type: string | undefined): string {
  const slug = path.posix.basename(new URL(url).pathname);
  if (!slug || slug === '/' || slug.includes('..')) throw new Error(`源文件地址无效：${url}`);
  return `${slug}${sourceFileExtension(type)}`;
}

export interface SourceFileRef {
  docId: string;
  name: string;
  type: string;
  version: string;
  url: string;
}

export interface SourceFileResult {
  docId: string;
  path: string;
  bytes: number;
  /** downloaded 表示本次真实下载，reused 表示命中已有文件 */
  source: 'downloaded' | 'reused';
}

export interface DownloadSourceFileOptions extends TransferOptions {
  storeDir: string;
  force?: boolean;
}

/** 下载一个源文件到 storeDir，已存在则跳过 */
export async function downloadSourceFile(
  ref: SourceFileRef,
  options: DownloadSourceFileOptions,
): Promise<SourceFileResult> {
  const file = path.join(path.resolve(options.storeDir), sourceFileName(ref.url, ref.type));

  if (!options.force) {
    const existing = await stat(file).catch(() => null);
    if (existing?.isFile() && existing.size > 0) {
      return { docId: ref.docId, path: file, bytes: existing.size, source: 'reused' };
    }
  }

  const { bytes } = await fetchFileTo(sourceFileUrl(ref.url), file, options);
  return { docId: ref.docId, path: file, bytes, source: 'downloaded' };
}
