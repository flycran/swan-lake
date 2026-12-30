import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiBusinessError, createClientConfig, routeDdsRequest } from './client-config';

afterEach(() => {
  vi.unstubAllGlobals();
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

describe('responseValidator', () => {
  const validate = createClientConfig().responseValidator!;

  it('业务成功码放行', async () => {
    await expect(validate({ code: '00000', msg: 'success', data: {} })).resolves.toBeUndefined();
    await expect(validate({ code: 0, msg: 'success', result: null })).resolves.toBeUndefined();
  });

  it('业务失败抛 ApiBusinessError 并带上业务码与 msg', async () => {
    const error = await validate({ code: '10009', msg: '画板不存在' }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiBusinessError);
    expect(error).toMatchObject({ code: '10009', msg: '画板不存在', message: '画板不存在' });
  });

  it('非封套响应（如设计源 JSON）放行', async () => {
    await expect(validate({ meta: {}, artboard: [] })).resolves.toBeUndefined();
  });
});
