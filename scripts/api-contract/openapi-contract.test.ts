import { describe, expect, it } from 'vitest';
import {
  createContractValidator,
  enumerateContractOperations,
  formatValidationError,
  responseSchemaPointer,
} from './openapi-contract';

const jsonResponse = (schema: unknown) => ({
  responses: { '200': { content: { 'application/json': { schema } } } },
});

function fixtureSpec() {
  return {
    openapi: '3.1.0',
    info: { title: 'fixture', version: '1.0.0' },
    paths: {
      '/api/first': {
        parameters: [
          { name: 'project_id', in: 'query', required: true, schema: { type: 'string' } },
        ],
        get: {
          operationId: 'first',
          parameters: [{ name: 'team_id', in: 'query', schema: { type: 'string' } }],
          ...jsonResponse({ $ref: '#/components/schemas/First' }),
        },
        post: {
          operationId: 'createFirst',
          ...jsonResponse({ type: 'object' }),
        },
        summary: '不是接口，应跳过',
      },
      '/api/second': {
        get: {
          operationId: 'second',
          responses: { '200': { content: { 'text/plain': { schema: { type: 'string' } } } } },
        },
      },
      '/api/third': {
        get: {
          operationId: 'third',
          responses: { '200': { description: '无 content' } },
        },
      },
      '/api/ignored': 'not-an-object',
    },
    components: {
      schemas: {
        First: {
          type: 'object',
          required: ['code', 'name'],
          properties: {
            code: { type: 'string' },
            name: { type: 'string' },
            internal: { type: 'string', description: '结构 UNVERIFIED' },
          },
        },
      },
    },
  };
}

describe('enumerateContractOperations', () => {
  it('枚举 specs 中所有 path + method，忽略非 operation 键', () => {
    const operations = enumerateContractOperations(fixtureSpec());
    expect(operations.map((operation) => operation.endpoint)).toEqual([
      'GET /api/first',
      'POST /api/first',
      'GET /api/second',
      'GET /api/third',
    ]);
    expect(operations.map((operation) => operation.operationId)).toEqual([
      'first',
      'createFirst',
      'second',
      'third',
    ]);
  });

  it('只为 200 application/json schema 生成 pointer，其余显式标记为 null', () => {
    const operations = enumerateContractOperations(fixtureSpec());
    expect(operations.map((operation) => operation.schemaPointer !== null)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it('合并 path 级与 operation 级参数，只保留 required', () => {
    const [first] = enumerateContractOperations(fixtureSpec());
    expect(first?.requiredParameters).toEqual([{ name: 'project_id', in: 'query' }]);
  });

  it('空 spec 返回空列表', () => {
    expect(enumerateContractOperations({})).toEqual([]);
    expect(enumerateContractOperations({ paths: null })).toEqual([]);
  });
});

describe('responseSchemaPointer', () => {
  it('按 JSON Pointer 规则转义 path 与 media type', () => {
    expect(responseSchemaPointer('/api/project/images', 'get')).toBe(
      '#/paths/~1api~1project~1images/get/responses/200/content/application~1json/schema',
    );
  });

  it('转义 ~ 字符', () => {
    expect(responseSchemaPointer('/api/~weird', 'post')).toBe(
      '#/paths/~1api~1~0weird/post/responses/200/content/application~1json/schema',
    );
  });
});

describe('createContractValidator', () => {
  it('解析 spec 内部 $ref 并校验响应', () => {
    const validate = createContractValidator(fixtureSpec());
    const [first] = enumerateContractOperations(fixtureSpec());
    expect(first).toBeDefined();
    if (!first) return;

    expect(validate(first, { code: '00000', name: 'sample' })).toBeNull();
    const errors = validate(first, { code: '00000' });
    expect(errors?.map(formatValidationError)).toEqual(["/ must have required property 'name'"]);
  });

  it('忽略标记为 UNVERIFIED 的属性', () => {
    const validate = createContractValidator(fixtureSpec());
    const [first] = enumerateContractOperations(fixtureSpec());
    if (!first) throw new Error('fixture 缺少接口');
    // internal 被剔除后，即使传入非法类型也不参与校验
    expect(validate(first, { code: '00000', name: 'sample', internal: 123 })).toBeNull();
  });

  it('未定义 schema 的 operation 调用时抛错', () => {
    const spec = fixtureSpec();
    const validate = createContractValidator(spec);
    const operation = enumerateContractOperations(spec).find(
      (item) => item.endpoint === 'GET /api/second',
    );
    if (!operation) throw new Error('fixture 缺少接口');
    expect(() => validate(operation, {})).toThrowError(/未定义 200 application\/json/);
  });

  it('缓存同一 pointer 的编译结果', () => {
    const spec = fixtureSpec();
    const validate = createContractValidator(spec);
    const [first] = enumerateContractOperations(spec);
    if (!first) throw new Error('fixture 缺少接口');
    expect(validate(first, { code: '00000', name: 'a' })).toBeNull();
    expect(validate(first, { code: '00000', name: 1 })).not.toBeNull();
  });
});
