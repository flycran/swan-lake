import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCachedFetch, parseCacheTtlMs, runWithoutCacheRead } from './cache';

afterEach(() => {
  vi.useRealTimers();
});

const ABSTRACT_FILE_LIST_URL = 'https://lanhuapp.com/workbench/api/workbench/abstractfile/list';
const COMMENT_ANCHOR_MULTI_URL = 'https://lanhuapp.com/api/comment/v1/anchor/multi';
const COMMENT_RESOURCE_MULTI_URL = 'https://lanhuapp.com/api/comment/v1/comment/resource/multi';
const READONLY_POST_URLS = [
  ABSTRACT_FILE_LIST_URL,
  COMMENT_ANCHOR_MULTI_URL,
  COMMENT_RESOURCE_MULTI_URL,
];

function jsonResponse(body: string, init?: ResponseInit): Response {
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

function createFetchCounter(response: () => Response) {
  const state = { calls: 0, bodies: [] as string[] };
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    state.calls += 1;
    state.bodies.push(await request.text());
    return response();
  };
  return { state, fetch };
}

describe('createCachedFetch 请求缓存', () => {
  it('invalidatePaths 只清掉指定路径的缓存条目', async () => {
    const { state, fetch } = createFetchCounter(() => jsonResponse('{"a":1}'));
    const cachedFetch = createCachedFetch({ fetch });
    const commentUrl = 'https://lanhuapp.com/api/comment/v1/comment/resource/multi';
    const otherUrl = 'https://lanhuapp.com/api/other';

    await cachedFetch(commentUrl, { method: 'POST', body: '{}' });
    await cachedFetch(otherUrl);
    cachedFetch.invalidatePaths(['/api/comment/v1/comment/resource/multi']);
    await cachedFetch(commentUrl, { method: 'POST', body: '{}' });
    await cachedFetch(otherUrl);

    expect(state.calls).toBe(3);
  });

  it('重复的 GET 请求命中缓存', async () => {
    const { state, fetch } = createFetchCounter(() => jsonResponse('{"a":1}'));
    const cachedFetch = createCachedFetch({ fetch });

    const first = await cachedFetch('https://lanhuapp.com/api/x');
    const second = await cachedFetch('https://lanhuapp.com/api/x');

    expect(state.calls).toBe(1);
    expect(await first.text()).toBe('{"a":1}');
    expect(await second.text()).toBe('{"a":1}');
    expect(second.status).toBe(200);
  });

  it('不同 URL 使用不同的缓存条目', async () => {
    const { state, fetch } = createFetchCounter(() => jsonResponse('{}'));
    const cachedFetch = createCachedFetch({ fetch });

    await cachedFetch('https://lanhuapp.com/api/x?a=1');
    await cachedFetch('https://lanhuapp.com/api/x?a=2');
    await cachedFetch('https://lanhuapp.com/api/x?a=1');

    expect(state.calls).toBe(2);
  });

  it('不同 Cookie 的缓存互相隔离', async () => {
    const { state, fetch } = createFetchCounter(() => jsonResponse('{}'));
    const cachedFetch = createCachedFetch({ fetch });
    const url = 'https://lanhuapp.com/api/x';

    await cachedFetch(url, { headers: { cookie: 'user=a' } });
    await cachedFetch(url, { headers: { cookie: 'user=b' } });
    await cachedFetch(url, { headers: { cookie: 'user=a' } });

    expect(state.calls).toBe(2);
  });

  it.each(READONLY_POST_URLS)('白名单 POST %s 相同 body 命中缓存', async (url) => {
    const { state, fetch } = createFetchCounter(() => jsonResponse('{"a":1}'));
    const cachedFetch = createCachedFetch({ fetch });
    const body = JSON.stringify({ tenantId: 't1', parentId: 0 });

    const first = await cachedFetch(url, { method: 'POST', body });
    const second = await cachedFetch(url, { method: 'POST', body });

    expect(state.calls).toBe(1);
    expect(state.bodies).toEqual([body]);
    expect(await first.text()).toBe('{"a":1}');
    expect(await second.text()).toBe('{"a":1}');
  });

  it('白名单 POST 不同 body 不命中缓存', async () => {
    const { state, fetch } = createFetchCounter(() => jsonResponse('{}'));
    const cachedFetch = createCachedFetch({ fetch });

    await cachedFetch(ABSTRACT_FILE_LIST_URL, { method: 'POST', body: '{"parentId":1}' });
    await cachedFetch(ABSTRACT_FILE_LIST_URL, { method: 'POST', body: '{"parentId":2}' });
    await cachedFetch(ABSTRACT_FILE_LIST_URL, { method: 'POST', body: '{"parentId":1}' });

    expect(state.calls).toBe(2);
  });

  it('不缓存白名单外的 POST 请求', async () => {
    const { state, fetch } = createFetchCounter(() => jsonResponse('{}'));
    const cachedFetch = createCachedFetch({ fetch });
    const url = 'https://lanhuapp.com/api/x';

    await cachedFetch(url, { method: 'POST', body: '{}' });
    await cachedFetch(url, { method: 'POST', body: '{}' });

    expect(state.calls).toBe(2);
  });

  it('不缓存非 2xx 响应', async () => {
    const { state, fetch } = createFetchCounter(() => jsonResponse('{}', { status: 418 }));
    const cachedFetch = createCachedFetch({ fetch });
    const url = 'https://lanhuapp.com/api/x';

    await cachedFetch(url);
    await cachedFetch(url);

    expect(state.calls).toBe(2);
  });

  it('TTL 到期后重新请求', async () => {
    vi.useFakeTimers();
    const { state, fetch } = createFetchCounter(() => jsonResponse('{}'));
    const cachedFetch = createCachedFetch({ ttlMs: 1000, fetch });
    const url = 'https://lanhuapp.com/api/x';

    await cachedFetch(url);
    await cachedFetch(url);
    expect(state.calls).toBe(1);

    vi.advanceTimersByTime(1000);

    await cachedFetch(url);
    expect(state.calls).toBe(2);
  });

  it('超过 maxResponseBytes 的响应不缓存', async () => {
    const { state, fetch } = createFetchCounter(() => jsonResponse('{"a":1}'));
    const cachedFetch = createCachedFetch({ maxResponseBytes: 2, fetch });
    const url = 'https://lanhuapp.com/api/x';

    await cachedFetch(url);
    await cachedFetch(url);

    expect(state.calls).toBe(2);
  });

  it('白名单 POST 超过 1MB 的响应不缓存', async () => {
    const bigBody = 'x'.repeat(1024 * 1024 + 1);
    const { state, fetch } = createFetchCounter(() => jsonResponse(bigBody));
    const cachedFetch = createCachedFetch({ fetch });
    const init = { method: 'POST', body: '{}' };

    await cachedFetch(ABSTRACT_FILE_LIST_URL, init);
    await cachedFetch(ABSTRACT_FILE_LIST_URL, init);

    expect(state.calls).toBe(2);
  });

  it('no_cache（runWithoutCacheRead）跳过缓存读取并刷新缓存', async () => {
    let value = 'v1';
    const { state, fetch } = createFetchCounter(() => jsonResponse(value));
    const cachedFetch = createCachedFetch({ fetch });
    const url = 'https://lanhuapp.com/api/x';

    expect(await (await cachedFetch(url)).text()).toBe('v1');
    expect(await (await cachedFetch(url)).text()).toBe('v1');
    expect(state.calls).toBe(1);

    value = 'v2';
    expect(await (await runWithoutCacheRead(() => cachedFetch(url))).text()).toBe('v2');
    expect(state.calls).toBe(2);

    expect(await (await cachedFetch(url)).text()).toBe('v2');
    expect(state.calls).toBe(2);
  });

  it('白名单 POST 的 no_cache 同样跳过读取并刷新缓存', async () => {
    let value = 'v1';
    const { state, fetch } = createFetchCounter(() => jsonResponse(value));
    const cachedFetch = createCachedFetch({ fetch });
    const init = { method: 'POST', body: '{"parentId":0}' };

    expect(await (await cachedFetch(ABSTRACT_FILE_LIST_URL, init)).text()).toBe('v1');
    value = 'v2';
    expect(
      await (await runWithoutCacheRead(() => cachedFetch(ABSTRACT_FILE_LIST_URL, init))).text(),
    ).toBe('v2');
    expect(state.calls).toBe(2);

    expect(await (await cachedFetch(ABSTRACT_FILE_LIST_URL, init)).text()).toBe('v2');
    expect(state.calls).toBe(2);
  });

  it('非白名单 POST 的 no_cache 行为不变：仍直通且不写缓存', async () => {
    const { state, fetch } = createFetchCounter(() => jsonResponse('{}'));
    const cachedFetch = createCachedFetch({ fetch });
    const url = 'https://lanhuapp.com/api/x';
    const init = { method: 'POST', body: '{}' };

    await runWithoutCacheRead(() => cachedFetch(url, init));
    await cachedFetch(url, init);
    await cachedFetch(url, init);

    expect(state.calls).toBe(3);
  });

  it('ttlMs 为 0 时禁用缓存：GET 与白名单 POST 都直通上游', async () => {
    const { state, fetch } = createFetchCounter(() => jsonResponse('{}'));
    const cachedFetch = createCachedFetch({ ttlMs: 0, fetch });
    const init = { method: 'POST', body: '{}' };

    await cachedFetch('https://lanhuapp.com/api/x');
    await cachedFetch('https://lanhuapp.com/api/x');
    await cachedFetch(ABSTRACT_FILE_LIST_URL, init);
    await cachedFetch(ABSTRACT_FILE_LIST_URL, init);

    expect(state.calls).toBe(4);
  });
});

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
