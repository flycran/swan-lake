import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CACHE_TTL_MS } from '../../utils/cache';
import {
  configureCacheTtl,
  configureHeaderCookieMode,
  createClientConfig,
  LANHU_COOKIE_HEADER,
  routeDdsRequest,
  runWithRequestCookie,
} from './client-config';

const savedCookie = process.env.LANHU_COOKIE;

afterEach(() => {
  vi.unstubAllGlobals();
  configureCacheTtl(DEFAULT_CACHE_TTL_MS);
  configureHeaderCookieMode(false);
  if (savedCookie === undefined) delete process.env.LANHU_COOKIE;
  else process.env.LANHU_COOKIE = savedCookie;
});

describe('routeDdsRequest', () => {
  it('把主站 DDS 路径改写到 DDS 域名并保留 Cookie', () => {
    const request = new Request(
      'https://lanhuapp.com/api/dds/image/store_schema_revise?version_id=version-id',
      { headers: { Cookie: 'session=cookie' } },
    );

    const routed = routeDdsRequest(request);

    expect(routed.url).toBe(
      'https://dds.lanhuapp.com/api/dds/image/store_schema_revise?version_id=version-id',
    );
    expect(routed.headers.get('Authorization')).toBeNull();
    expect(routed.headers.get('Cookie')).toBe('session=cookie');
  });

  it('不改写主站其他请求', () => {
    const request = new Request('https://lanhuapp.com/api/project/image?image_id=image-id');

    expect(routeDdsRequest(request).url).toBe(request.url);
  });
});

describe('configureCacheTtl', () => {
  it('ttlMs 为 0 时禁用全局响应缓存', async () => {
    const fetchMock = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    configureCacheTtl(0);
    const fetchFn = createClientConfig().fetch!;

    await fetchFn('https://lanhuapp.com/api/x');
    await fetchFn('https://lanhuapp.com/api/x');

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('auth', () => {
  function getAuth(): () => Promise<string> {
    const auth = createClientConfig().auth;
    if (typeof auth !== 'function') throw new Error('auth 不是函数');
    return async () => (await auth({} as never)) as string;
  }

  it('读取 LANHU_COOKIE 环境变量', async () => {
    process.env.LANHU_COOKIE = 'env-cookie';
    expect(await getAuth()()).toBe('env-cookie');
  });

  it('请求上下文的 Cookie 优先于环境变量', async () => {
    process.env.LANHU_COOKIE = 'env-cookie';
    expect(await runWithRequestCookie('header-cookie', getAuth())).toBe('header-cookie');
  });

  it('没有 Cookie 时提示设置 LANHU_COOKIE 环境变量', async () => {
    delete process.env.LANHU_COOKIE;
    await expect(getAuth()()).rejects.toThrow('LANHU_COOKIE 环境变量');
  });

  it('--no-cookie 模式下没有 Cookie 时提示客户端在请求头中携带', async () => {
    delete process.env.LANHU_COOKIE;
    configureHeaderCookieMode(true);
    await expect(getAuth()()).rejects.toThrow(LANHU_COOKIE_HEADER);
  });
});
