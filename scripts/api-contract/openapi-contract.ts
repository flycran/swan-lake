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
 * 标记只表示字段用途或结构未知；取值未穷举、样本有限不算未验证。
 */
const UNRELIABLE_MARKER = /unverified|unreliable/i;

type JsonValue = unknown;
type SchemaNode = { [key: string]: JsonValue };
type SchemaVisitor = (parent: SchemaNode, key: string, child: SchemaNode) => void;

// OpenAPI spec 为动态 YAML 结构，字段访问全部走索引签名
// biome-ignore lint/suspicious/noExplicitAny: 没有稳定的静态 schema 可声明
export type ContractSpec = any;

export function isRecord(value: unknown): value is SchemaNode {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** JSON Pointer 转义：`~` → `~0`，`/` → `~1` */
function escapeJsonPointer(segment: string): string {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1');
}

/** 200 application/json 响应 schema 的 JSON Pointer */
function responseSchemaPointer(path: string, method: string): string {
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

export interface ContractRequest {
  url: string;
  method: string;
}

/** description 命中未验证标记的 schema 节点 */
export function isUnreliableSchema(node: JsonValue): boolean {
  if (!isRecord(node)) return false;
  const description = node.description;
  return typeof description === 'string' && UNRELIABLE_MARKER.test(description);
}

/** 深度遍历所有带 properties 的 schema 节点，逐个属性回调 */
function walkSchemaProperties(node: JsonValue, visit: SchemaVisitor): void {
  if (Array.isArray(node)) {
    for (const item of node) walkSchemaProperties(item, visit);
    return;
  }
  if (!isRecord(node)) return;
  const properties = node.properties;
  if (isRecord(properties)) {
    for (const [key, child] of Object.entries(properties)) {
      if (isRecord(child)) visit(node, key, child);
    }
  }
  for (const value of Object.values(node)) walkSchemaProperties(value, visit);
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

const document = stripUnreliableProperties(structuredClone(loadContractSpec())) as SchemaNode;
document.$id = SPEC_ID;
// spec 根节点含 openapi/info 等非 schema 关键字，整文档挂载需关闭 strict
const ajv = new Ajv2020({ allErrors: true, strict: false });
ajv.addSchema(document);
const cache = new Map<string, ReturnType<Ajv2020['compile']>>();

/** 根据 RequestResult.request 的 URL + method 现场找 schema 并校验响应 */
export function validateResponse(request: ContractRequest, payload: unknown): ErrorObject[] | null {
  const path = new URL(request.url).pathname;
  const method = request.method.toLowerCase();
  const key = `${method} ${path}`;
  let validate = cache.get(key);
  if (!validate) {
    const ref = `${SPEC_ID}${responseSchemaPointer(path, method)}`;
    if (!ajv.getSchema(ref)) {
      throw new Error(`spec 未定义 ${request.method} ${path} 的 200 application/json 响应结构`);
    }
    validate = ajv.compile({ $ref: ref });
    cache.set(key, validate);
  }
  return validate(payload) ? null : (validate.errors ?? []);
}

/** 供报告/测试复用的校验错误格式化 */
export function formatValidationError(error: ErrorObject): string {
  const location = error.instancePath || '/';
  return error.message ? `${location} ${error.message}` : location;
}
