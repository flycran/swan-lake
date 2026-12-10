import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** 重试与超时设置 */
export interface TransferOptions {
  retries?: number;
  timeoutMs?: number;
}

/** 下载 URL 到内存，失败按次数重试 */
export async function fetchFile(url: string, options: TransferOptions = {}): Promise<Buffer> {
  const retries = options.retries ?? 2;
  const timeoutMs = options.timeoutMs ?? 30_000;

  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (error) {
      if (attempt >= retries) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
    }
  }
}

/** 下载 URL 到 dest，先写 .part 再改名；返回字节数 */
export async function fetchFileTo(
  url: string,
  dest: string,
  options: TransferOptions = {},
): Promise<{ bytes: number }> {
  const buffer = await fetchFile(url, options);
  const temporary = `${dest}.part`;
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(temporary, buffer);
  await rename(temporary, dest);
  return { bytes: buffer.byteLength };
}
