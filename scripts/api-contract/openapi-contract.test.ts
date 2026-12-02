import { describe, expect, it } from 'vitest';
import { injectDeprecatedMarkers, validateResponse } from './openapi-contract';

const request = (url: string, method = 'GET') => ({ url, method });

describe('validateResponse', () => {
  it('spec 没有对应 200 application/json schema 时抛错', () => {
    expect(() => validateResponse(request('https://lanhuapp.com/api/missing'), {})).toThrowError(
      /未定义 GET \/api\/missing 的 200 application\/json/,
    );
  });
});

describe('injectDeprecatedMarkers', () => {
  it('把 UNVERIFIED 属性标记为 deprecated，供代码生成使用', () => {
    const spec = injectDeprecatedMarkers({
      components: {
        schemas: {
          First: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              internal: { type: 'string', description: '结构 UNVERIFIED' },
            },
          },
        },
      },
    });
    expect(spec.components.schemas.First.properties.internal.deprecated).toBe(true);
    expect(spec.components.schemas.First.properties.name.deprecated).toBeUndefined();
  });
});
