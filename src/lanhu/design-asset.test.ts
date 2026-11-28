import { beforeEach, describe, expect, it, vi } from 'vitest';

// client-config 在模块加载时读取环境变量并创建缓存 fetch，须在 import 前完成注入
const { fetchMock } = vi.hoisted(() => {
  process.env.LANHU_COOKIE ||= 'test-cookie';
  return { fetchMock: vi.fn() };
});

vi.mock('../utils/cache', () => ({
  createCachedFetch: () => fetchMock,
}));

import { downloadAsset, pickSliceAsset } from './design-asset';

const pngUrl = 'https://lanhu-oss-2537-2.lanhuapp.com/slice.png';
const svgUrl = 'https://lanhu-oss-2537-2.lanhuapp.com/slice.svg';

/** fetch 收到的形态由 client 实现决定，这里只关心最终请求的 URL */
function requestUrl(): string {
  const input = fetchMock.mock.calls.at(-1)?.[0] as Request | URL | string;
  return input instanceof Request ? input.url : String(input);
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(
    async () =>
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      }),
  );
});

describe('downloadAsset', () => {
  it('保留 URL 的查询参数（签名 URL 丢参数即失效）', async () => {
    const url = `${pngUrl}?Expires=1&Signature=x`;

    await downloadAsset(url);

    expect(requestUrl()).toBe(url);
  });

  it('响应缺 content-type 时按扩展名推断 mime', async () => {
    fetchMock.mockImplementation(async () => new Response(new Uint8Array([1])));

    await expect(downloadAsset(svgUrl)).resolves.toMatchObject({ mimeType: 'image/svg+xml' });
  });
});

describe('pickSliceAsset', () => {
  it('请求格式缺失时回退另一种，都没有则返回 null', () => {
    expect(pickSliceAsset({ isNew: true, svgUrl }, 'png')).toEqual({ url: svgUrl, format: 'svg' });
    expect(pickSliceAsset({ isNew: true, imageUrl: pngUrl }, 'svg')).toEqual({
      url: pngUrl,
      format: 'png',
    });
    expect(pickSliceAsset(undefined)).toBeNull();
  });
});
