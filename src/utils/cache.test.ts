import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCachedFetch } from './cache';

afterEach(() => {
  vi.useRealTimers();
});

function jsonResponse(body: string, init?: ResponseInit): Response {
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

function createFetchCounter(response: () => Response) {
  const state = { calls: 0 };
  const fetch = async () => {
    state.calls += 1;
    return response();
  };
  return { state, fetch };
}

describe('createCachedFetch 请求缓存', () => {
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

  it('不缓存非 GET 请求', async () => {
    const { state, fetch } = createFetchCounter(() => jsonResponse('{}'));
    const cachedFetch = createCachedFetch({ fetch });
    const url = 'https://lanhuapp.com/api/x';

    await cachedFetch(url, { method: 'POST' });
    await cachedFetch(url, { method: 'POST' });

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
});
