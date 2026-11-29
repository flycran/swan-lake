import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export type AssetOutputMode = 'image' | 'path';

export interface BinaryAsset {
  data: ArrayBuffer | Uint8Array;
  mimeType: string;
}

/** 系统临时目录下的固定命名空间，避免与其他程序的临时文件混放 */
export const TEMP_NAMESPACE = 'swan-lake';

export function toBuffer(data: ArrayBuffer | Uint8Array): Buffer {
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
}

/** 把二进制资产转成 MCP image 内容块 */
export function imageContent(asset: BinaryAsset) {
  return {
    type: 'image' as const,
    data: toBuffer(asset.data).toString('base64'),
    mimeType: asset.mimeType,
  };
}

/** 文件名只保留跨平台安全字符；附加原始名的哈希，避免不同原字符清洗后撞名 */
export function sanitizeFileName(name: string): string {
  const extension = path.extname(name);
  const stem = extension ? name.slice(0, -extension.length) : name;
  const safeStem = stem.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'asset';
  const safeExtension = extension.replace(/[^A-Za-z0-9.]+/g, '');
  const hash = createHash('sha256').update(name).digest('hex').slice(0, 12);
  return `${safeStem}-${hash}${safeExtension}`;
}

/** 写入系统临时目录的 swan-lake 命名空间，返回绝对路径 */
export async function writeTempAsset(fileName: string, asset: BinaryAsset): Promise<string> {
  const dir = path.join(tmpdir(), TEMP_NAMESPACE);
  await mkdir(dir, { recursive: true });
  const filePath = path.join(dir, sanitizeFileName(fileName));
  await writeFile(filePath, toBuffer(asset.data));
  return filePath;
}
