import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchFile, fetchFileTo } from './transfer';

const originalFetch = globalThis.fetch;
let tempDir: string;

function response(data = new Uint8Array([1, 2, 3])): Response {
  return {
    ok: true,
    arrayBuffer: async () => data.buffer,
  } as Response;
}

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'swan-lake-transfer-'));
});

afterEach(async () => {
  globalThis.fetch = originalFetch;
  vi.useRealTimers();
  await rm(tempDir, { recursive: true, force: true });
});

describe('fetchFile', () => {
  it('下载成功时返回 Buffer', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(response(new Uint8Array([4, 5]))) as never;

    await expect(fetchFile('https://example.test/a')).resolves.toEqual(Buffer.from([4, 5]));
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://example.test/a',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('HTTP 失败时按 retries 重试后成功', async () => {
    vi.useFakeTimers();
    const mockedFetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 } as Response)
      .mockResolvedValueOnce(response(new Uint8Array([9])));
    globalThis.fetch = mockedFetch as never;

    const promise = fetchFile('https://example.test/a', { retries: 1 });
    await vi.advanceTimersByTimeAsync(300);
    await expect(promise).resolves.toEqual(Buffer.from([9]));
    expect(mockedFetch).toHaveBeenCalledTimes(2);
  });

  it('网络异常时重试，超过次数后抛出最后一次错误', async () => {
    vi.useFakeTimers();
    const mockedFetch = vi.fn().mockRejectedValue(new Error('network down'));
    globalThis.fetch = mockedFetch as never;

    const promise = fetchFile('https://example.test/a', { retries: 1 });
    const assertion = expect(promise).rejects.toThrow('network down');
    await vi.advanceTimersByTimeAsync(300);

    await assertion;
    expect(mockedFetch).toHaveBeenCalledTimes(2);
  });

  it('retries=0 时 HTTP 错误立即抛出', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 }) as never;

    await expect(fetchFile('https://example.test/a', { retries: 0 })).rejects.toThrow('HTTP 500');
  });
});

describe('fetchFileTo', () => {
  it('先写 .part 再改名为目标文件', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(response(new Uint8Array([7, 8]))) as never;
    const dest = path.join(tempDir, 'nested', 'file.bin');

    const result = await fetchFileTo('https://example.test/a', dest);

    expect(result).toBeUndefined();
    await expect(readFile(dest)).resolves.toEqual(Buffer.from([7, 8]));
    await expect(stat(`${dest}.part`)).rejects.toThrow();
  });
});
