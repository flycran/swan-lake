import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { v4 } from 'uuid';
import { type AppMimeType, extractExt, TEMP_NAMESPACE, toBuffer } from './utils/assetOutput';

/** stdio 模式的文件输出目录 */
const LOCAL_DIR = path.join(tmpdir(), TEMP_NAMESPACE, 'file');

/** HTTP 模式的文件目录，通过 /files/* 提供下载 */
export const HTTP_FILE_DIR = path.join(tmpdir(), TEMP_NAMESPACE, 'http-file');

/** HTTP 模式的文件 URL 前缀；undefined 表示 stdio 本地文件模式 */
let httpBaseUrl: string | undefined;

/**
 * 启用 HTTP 文件输出：文件写入 HTTP 文件目录并返回 `<base>/files/<name>`。
 *
 * `publicUrl` 未配置时 base 为占位符 `<server-url>`，由客户端自行拼出完整地址。
 */
export function enableHttpFileOutput(publicUrl?: string): void {
  const base = publicUrl?.trim().replace(/\/+$/, '');
  httpBaseUrl = base || '<server-url>';
}

/** 关闭 HTTP 文件输出，恢复为 stdio 本地文件模式 */
export function disableHttpFileOutput(): void {
  httpBaseUrl = undefined;
}

/** 当前是否以 HTTP 模式运行 */
export function isHttpMode(): boolean {
  return httpBaseUrl !== undefined;
}

/** 写出文件并返回给 Agent 的定位：stdio 是绝对路径，HTTP 模式是下载 URL */
export async function writeOutputFile(
  data: ArrayBuffer | Uint8Array,
  mimeType: AppMimeType,
): Promise<string> {
  const http = isHttpMode();
  const dir = http ? HTTP_FILE_DIR : LOCAL_DIR;
  await mkdir(dir, { recursive: true });
  const name = `${v4()}.${extractExt(mimeType)}`;
  const filePath = path.join(dir, name);
  await writeFile(filePath, toBuffer(data));
  return http ? `${httpBaseUrl}/files/${name}` : filePath;
}
