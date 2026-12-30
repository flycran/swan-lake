import { afterEach, describe, expect, it } from 'vitest';
import {
  configureCacheTtl,
  DEFAULT_CACHE_TTL_MS,
  invalidateOperations,
  parseCacheTtlMs,
  read,
  runWithoutCacheRead,
} from './query-client';

afterEach(() => {
  configureCacheTtl(DEFAULT_CACHE_TTL_MS);
});

function counterOptions(id = 'listImageComments') {
  let calls = 0;
  return {
    callCount: () => calls,
    options: () => ({
      queryKey: [{ _id: id }],
      queryFn: async () => ++calls,
    }),
  };
}

describe('parseCacheTtlMs', () => {
  it('不传时取默认 10 分钟（600000 毫秒）', () => {
    expect(parseCacheTtlMs(undefined)).toBe(600_000);
  });

  it('按秒换算为毫秒，0 表示禁用缓存', () => {
    expect(parseCacheTtlMs('60')).toBe(60_000);
    expect(parseCacheTtlMs(60)).toBe(60_000);
    expect(parseCacheTtlMs('0')).toBe(0);
    expect(parseCacheTtlMs(0)).toBe(0);
  });

  it('负数或非整数报错', () => {
    for (const raw of ['-1', -1, '1.5', 1.5, 'abc', '', '1e3']) {
      expect(() => parseCacheTtlMs(raw)).toThrow('无效的 --cache-ttl');
    }
  });
});

describe('read', () => {
  it('同一 queryKey 第二次命中缓存，不重复请求', async () => {
    const counter = counterOptions();

    expect(await read(counter.options())).toBe(1);
    expect(await read(counter.options())).toBe(1);
    expect(counter.callCount()).toBe(1);
  });

  it('runWithoutCacheRead 回源并刷新缓存', async () => {
    const counter = counterOptions();

    expect(await read(counter.options())).toBe(1);
    expect(await runWithoutCacheRead(() => read(counter.options()))).toBe(2);
    expect(await read(counter.options())).toBe(2);
  });

  it('invalidateOperations 让对应 _id 的缓存失效', async () => {
    const counter = counterOptions();

    expect(await read(counter.options())).toBe(1);
    invalidateOperations(['listImageComments']);
    expect(await read(counter.options())).toBe(2);
  });

  it('ttl 为 0 时禁用缓存', async () => {
    configureCacheTtl(0);
    const counter = counterOptions();

    expect(await read(counter.options())).toBe(1);
    expect(await read(counter.options())).toBe(2);
  });
});
