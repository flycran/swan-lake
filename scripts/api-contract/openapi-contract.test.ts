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
  it('取值未穷举不等于字段未验证', () => {
    const spec = injectDeprecatedMarkers({
      components: {
        schemas: {
          First: {
            type: 'object',
            properties: {
              type: { type: 'string', description: '设计画板携带其他取值，不在此枚举' },
            },
          },
        },
      },
    });
    expect(spec.components.schemas.First.properties.type.deprecated).toBeUndefined();
  });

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
