import { describe, expect, it } from 'vitest';
import { imageProxyUrl } from './imageUrl';

describe('imageProxyUrl', () => {
  it('http(s) 地址走代理并编码查询参数', () => {
    expect(imageProxyUrl('https://a.lanhuapp.com/a.png?x=1&y=2')).toBe(
      '/api/image?url=https%3A%2F%2Fa.lanhuapp.com%2Fa.png%3Fx%3D1%26y%3D2',
    );
    expect(imageProxyUrl('http://a.lanhuapp.com/a.png')).toBe(
      '/api/image?url=http%3A%2F%2Fa.lanhuapp.com%2Fa.png',
    );
  });

  it('非 http(s) 地址原样返回', () => {
    expect(imageProxyUrl('')).toBe('');
    expect(imageProxyUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(imageProxyUrl('/local/a.png')).toBe('/local/a.png');
  });
});
