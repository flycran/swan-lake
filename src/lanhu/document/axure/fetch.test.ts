import { beforeEach, describe, expect, it, vi } from 'vitest';

// client-config 在模块加载时读取环境变量并创建缓存 fetch，须在 import 前完成注入
const { fetchMock } = vi.hoisted(() => {
  process.env.LANHU_COOKIE ||= 'test-cookie';
  return { fetchMock: vi.fn() };
});

vi.mock('../../../utils/cache', () => ({
  createCachedFetch: () => fetchMock,
}));

import { fetchAxurePageMapping } from './fetch';

const mapping = { url: 'page.html', html: { src: 'page.html', sign_md5: 'aaa.html' } };

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(
    async () =>
      new Response(JSON.stringify(mapping), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  );
});

describe('fetchAxurePageMapping', () => {
  it('按 mapping_md5 请求固定 CDN 路径', async () => {
    const res = await fetchAxurePageMapping('1d7f34782c053592ceea9bb2681a79e7');
    const request = fetchMock.mock.calls[0]![0] as Request;
    expect(request.url).toBe('https://axure-file.lanhuapp.com/1d7f34782c053592ceea9bb2681a79e7');
    expect(res.data).toEqual(mapping);
  });
});
