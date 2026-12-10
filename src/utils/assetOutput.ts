export type AppMimeType = `${'image' | 'text' | 'application'}/${string}`;

/** 系统临时目录下的固定命名空间，避免与其他程序的临时文件混放 */
export const TEMP_NAMESPACE = 'swan-lake';

export function toBuffer(data: ArrayBuffer | Uint8Array): Buffer {
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
}

/** Office 文档的 MIME 没有简短 subtype，单独映射为常见扩展名 */
const OFFICE_EXTENSIONS: Record<string, string> = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};

/** 从 MIME 类型提取文件后缀 */
export function extractExt(mimeType: string): string {
  const normalized = mimeType.trim().toLowerCase();
  const office = OFFICE_EXTENSIONS[normalized.split(';')[0]!.trim()];
  if (office) return office;

  // 去掉参数（;charset=xxx），取 subtype，顺便去掉 x- 前缀和 +suffix
  const match = /^[^/]+\/(?:x-)?([^/;+\s]+)/i.exec(normalized);
  if (!match?.[1]) throw new Error(`无法从 ${mimeType} 提取后缀名`);
  return match[1];
}
