import { readFileSync } from 'node:fs';
import Ajv2020, { type ErrorObject } from 'ajv/dist/2020';
import { parse } from 'yaml';

/**
 * 逆向整理的 OpenAPI 契约（Apifox 导出快照，只读）。
 * OpenAPI 3.1 = JSON Schema 2020-12，ajv/dist/2020 原生可校验。
 */
export const CONTRACT_SPEC_PATH = 'lanhu-api-reverse.openapi.json';

/**
 * 「未验证」标记约定：Apifox 会丢弃 JSON Schema 里的自定义属性，
 * 因此契约中不可靠/未验证的字段只能通过 description 关键词标记，
 * 校验时忽略这些属性（结构未知，不能当作漂移）。
 */
const UNRELIABLE_MARKER = /unverified|unreliable/i;

type JsonValue = unknown;
type SchemaNode = { [key: string]: JsonValue };
type SchemaVisitor = (parent: SchemaNode, key: string, child: SchemaNode) => void;

// OpenAPI spec 为动态 YAML 结构，字段访问全部走索引签名
// biome-ignore lint/suspicious/noExplicitAny: 没有稳定的静态 schema 可声明
export type ContractSpec = any;

/** OpenAPI 允许的 operation 键；`paths` 下的其它键（parameters/summary 等）不是接口 */
export const HTTP_METHODS = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
] as const;

export type HttpMethod = (typeof HTTP_METHODS)[number];

export interface ContractOperationParameter {
  name: string;
  in: string;
}

export interface ContractOperation {
  method: HttpMethod;
  path: string;
  /** 报告里的接口标识，如 `GET /api/project/images` */
  endpoint: string;
  operationId?: string;
  /** 200 application/json 响应 schema 的 JSON Pointer；spec 未定义时为 null */
  schemaPointer: string | null;
  /** spec 中必填的参数（探测实现需要自行满足） */
  requiredParameters: readonly ContractOperationParameter[];
}

export function isRecord(value: JsonValue): value is SchemaNode {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** JSON Pointer 转义：`~` → `~0`，`/` → `~1` */
export function escapeJsonPointer(segment: string): string {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1');
}

/** 200 application/json 响应 schema 的 JSON Pointer */
export function responseSchemaPointer(path: string, method: HttpMethod): string {
  return [
    '#',
    'paths',
    escapeJsonPointer(path),
    method,
    'responses',
    '200',
    'content',
    escapeJsonPointer('application/json'),
    'schema',
  ].join('/');
}

function readOperationParameters(
  item: SchemaNode,
  operation: SchemaNode,
): ContractOperationParameter[] {
  const merged = [
    ...(Array.isArray(item.parameters) ? item.parameters : []),
    ...(Array.isArray(operation.parameters) ? operation.parameters : []),
  ];
  return merged
    .filter(isRecord)
    .filter((parameter) => parameter.required === true)
    .map((parameter) => ({
      name: typeof parameter.name === 'string' ? parameter.name : '',
      in: typeof parameter.in === 'string' ? parameter.in : '',
    }))
    .filter((parameter) => parameter.name.length > 0);
}

function readResponseSchema(operation: SchemaNode): SchemaNode | null {
  const responses = isRecord(operation.responses) ? operation.responses : null;
  const response = responses ? responses['200'] : null;
  if (!isRecord(response) || !isRecord(response.content)) return null;
  const mediaType = response.content['application/json'];
  if (!isRecord(mediaType) || !isRecord(mediaType.schema)) return null;
  return mediaType.schema;
}

/**
 * 从 spec 枚举全部 path + method，不维护手工接口清单。
 * 没有 200 application/json 响应 schema 的 operation 也会列出（schemaPointer=null），
 * 由调用方显式跳过并说明原因，避免新增接口被静默漏掉。
 */
export function enumerateContractOperations(spec: ContractSpec): ContractOperation[] {
  const paths = isRecord(spec?.paths) ? spec.paths : {};
  const operations: ContractOperation[] = [];
  for (const [path, item] of Object.entries(paths)) {
    if (!isRecord(item)) continue;
    for (const method of HTTP_METHODS) {
      const operation = item[method];
      if (!isRecord(operation)) continue;
      operations.push({
        method,
        path,
        endpoint: `${method.toUpperCase()} ${path}`,
        operationId: typeof operation.operationId === 'string' ? operation.operationId : undefined,
        schemaPointer: readResponseSchema(operation) ? responseSchemaPointer(path, method) : null,
        requiredParameters: readOperationParameters(item, operation),
      });
    }
  }
  return operations;
}

/** description 命中未验证标记的 schema 节点 */
export function isUnreliableSchema(node: JsonValue): boolean {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return false;
  const description = (node as SchemaNode).description;
  return typeof description === 'string' && UNRELIABLE_MARKER.test(description);
}

/** 深度遍历所有带 properties 的 schema 节点，逐个属性回调 */
function walkSchemaProperties(node: JsonValue, visit: SchemaVisitor): void {
  if (node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkSchemaProperties(item, visit);
    return;
  }
  const schema = node as SchemaNode;
  const properties = schema.properties;
  if (properties !== null && typeof properties === 'object' && !Array.isArray(properties)) {
    for (const [key, child] of Object.entries(properties)) {
      if (child !== null && typeof child === 'object' && !Array.isArray(child)) {
        visit(schema, key, child as SchemaNode);
      }
    }
  }
  for (const value of Object.values(schema)) walkSchemaProperties(value, visit);
}

/** 给 description 带未验证标记的属性注入标准 deprecated 标志（供代码生成用） */
export function injectDeprecatedMarkers(spec: ContractSpec): ContractSpec {
  walkSchemaProperties(spec, (_parent, _key, child) => {
    if (isUnreliableSchema(child)) child.deprecated = true;
  });
  return spec;
}

/** 剔除未验证属性使其不参与校验，并同步清理 required / x-apifox-orders 中的引用 */
export function stripUnreliableProperties(spec: JsonValue): JsonValue {
  walkSchemaProperties(spec, (parent, key, child) => {
    if (!isUnreliableSchema(child)) return;
    delete (parent.properties as SchemaNode)[key];
    const { required } = parent;
    if (Array.isArray(required)) {
      parent.required = required.filter((name) => name !== key);
    }
    const orders = parent['x-apifox-orders'];
    if (Array.isArray(orders)) {
      parent['x-apifox-orders'] = orders.filter((name) => name !== key);
    }
  });
  return spec;
}

/** 读取契约 spec（每次重新解析，返回独立对象） */
export function loadContractSpec(): ContractSpec {
  return parse(readFileSync(CONTRACT_SPEC_PATH, 'utf8')) as ContractSpec;
}

const SPEC_ID = 'lanhu-api-contract';

export type ContractValidator = (
  operation: ContractOperation,
  payload: JsonValue,
) => ErrorObject[] | null;

/**
 * 基于同一份 spec 构建校验器（响应 schema 常含内部 $ref，整份文档挂进 ajv 才能解析）。
 * spec 会先剔除未验证属性，并按 schemaPointer 缓存编译结果。
 */
export function createContractValidator(spec: ContractSpec): ContractValidator {
  const document = stripUnreliableProperties(structuredClone(spec)) as SchemaNode;
  document.$id = SPEC_ID;
  // spec 根节点含 openapi/info 等非 schema 关键字，整文档挂载需关闭 strict
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  ajv.addSchema(document);
  const cache = new Map<string, ReturnType<Ajv2020['compile']>>();

  return (operation, payload) => {
    if (!operation.schemaPointer) {
      throw new Error(`${operation.endpoint} 未定义 200 application/json 响应 schema`);
    }
    let validate = cache.get(operation.schemaPointer);
    if (!validate) {
      validate = ajv.compile({ $ref: `${SPEC_ID}${operation.schemaPointer}` });
      cache.set(operation.schemaPointer, validate);
    }
    return validate(payload) ? null : (validate.errors ?? []);
  };
}

/** 供报告/测试复用的校验错误格式化 */
export function formatValidationError(error: ErrorObject): string {
  const location = error.instancePath || '/';
  return error.message ? `${location} ${error.message}` : location;
}
