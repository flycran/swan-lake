import { beforeEach, describe, expect, it, vi } from 'vitest';

// client-config 在模块加载时读取环境变量并创建缓存 fetch，须在 import 前完成注入
const { fetchMock } = vi.hoisted(() => {
  process.env.LANHU_COOKIE ||= 'test-cookie';
  return { fetchMock: vi.fn() };
});

vi.mock('../../utils/cache', () => ({
  createCachedFetch: () => fetchMock,
}));

import { fetchDesignSource } from './fetch';

const doc = { meta: { device: 'Web @1x' }, assets: [], artboard: { layers: [] } };

beforeEach(() => {
  fetchMock.mockReset();
  // 每次调用返回新 Response，body 只允许消费一次
  fetchMock.mockImplementation(
    async () =>
      new Response(JSON.stringify(doc), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  );
});

describe('fetchDesignSource', () => {
  it('请求打到输入的完整签名 URL（query 一旦丢失签名即失效）', async () => {
    const jsonUrl =
      'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/FigmaJSONabc.json?Expires=123&Signature=x';

    const res = await fetchDesignSource(jsonUrl);

    const request = fetchMock.mock.calls[0]![0] as Request;
    expect(request.url).toBe(jsonUrl);
    expect(JSON.parse(res.data as string)).toEqual(doc);
  });
});
