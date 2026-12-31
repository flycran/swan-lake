import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  disableHttpFileOutput,
  enableHttpFileOutput,
  HTTP_FILE_DIR,
  isHttpMode,
  writeOutputFile,
} from './file-output';

afterEach(() => {
  disableHttpFileOutput();
});

describe('writeOutputFile', () => {
  it('stdio 模式写入本地文件并返回绝对路径', async () => {
    const location = await writeOutputFile(new Uint8Array([1, 2, 3]), 'image/png');

    expect(isHttpMode()).toBe(false);
    expect(location).toMatch(/[/\\]swan-lake[/\\]file[/\\][0-9a-f-]+\.png$/);
    expect(await readFile(location)).toEqual(Buffer.from([1, 2, 3]));
    await rm(location, { force: true });
  });

  it('HTTP 模式写入 HTTP 文件目录并返回 public-url 下的下载 URL', async () => {
    enableHttpFileOutput('https://example.com:8443/prefix/');
    const location = await writeOutputFile(new Uint8Array([1, 2, 3]), 'image/png');

    expect(isHttpMode()).toBe(true);
    expect(location).toMatch(/^https:\/\/example\.com:8443\/prefix\/files\/[0-9a-f-]+\.png$/);

    const filePath = path.join(HTTP_FILE_DIR, path.basename(location));
    expect(await readFile(filePath)).toEqual(Buffer.from([1, 2, 3]));
    await rm(filePath, { force: true });
  });

  it('未配置 public-url 时返回 <server-url> 占位符', async () => {
    enableHttpFileOutput();
    const location = await writeOutputFile(new Uint8Array([1, 2, 3]), 'image/png');

    expect(location).toMatch(/^<server-url>\/files\/[0-9a-f-]+\.png$/);
    await rm(path.join(HTTP_FILE_DIR, path.basename(location)), { force: true });
  });
});
