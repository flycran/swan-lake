import { describe, expect, it } from 'vitest';
import { routeDdsRequest } from './client-config';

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
