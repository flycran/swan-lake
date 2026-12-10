import type { AppMimeType } from '../../utils/assetOutput';
import { issueReason } from '../issue';
import { fetchFile, type TransferOptions } from './transfer';

/** Axure 资源 CDN，源文件也从这里取 */
export const SOURCE_CDN = 'https://axure-file.lanhuapp.com';

const SOURCE_MIME: Record<string, AppMimeType> = {
  pdf: 'application/pdf',
  word: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  excel: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/** 文档类型对应的 MIME；未适配的类型引导到 issue */
export function sourceFileMimeType(type: string | undefined): AppMimeType {
  const mime = type ? SOURCE_MIME[type] : undefined;
  if (!mime) throw new Error(issueReason(`未适配的文档类型 ${type ?? '(缺失)'}`));
  return mime;
}

/** 源文件在 CDN 上的地址：只保留 pathname，统一走固定域名 */
export function sourceFileUrl(url: string): string {
  return `${SOURCE_CDN}${new URL(url).pathname}`;
}

export interface SourceFileRef {
  type: string;
  url: string;
}

export interface SourceFileResult {
  data: Buffer;
  mimeType: AppMimeType;
}

export type DownloadSourceFileOptions = TransferOptions;

/** 下载一个源文件到内存 */
export async function downloadSourceFile(
  ref: SourceFileRef,
  options: DownloadSourceFileOptions = {},
): Promise<SourceFileResult> {
  const data = await fetchFile(sourceFileUrl(ref.url), options);
  return { data, mimeType: sourceFileMimeType(ref.type) };
}
