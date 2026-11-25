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

/** 参与每日契约校验的 endpoint 注册表，新增 API 时在此加一行 */
export const contractEndpoints = {
  'GET /api/project/images':
    '#/paths/~1api~1project~1images/get/responses/200/content/application~1json/schema',
} as const satisfies Record<string, string>;

export type ContractEndpoint = keyof typeof contractEndpoints;

type JsonValue = unknown;
type SchemaNode = { [key: string]: JsonValue };
type SchemaVisitor = (parent: SchemaNode, key: string, child: SchemaNode) => void;

// OpenAPI spec 为动态 YAML 结构，字段访问全部走索引签名
// biome-ignore lint/suspicious/noExplicitAny: 没有稳定的静态 schema 可声明
export type ContractSpec = any;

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

// endpoint 响应 schema 含内部 $ref（如 ImageSummary），整体挂进 ajv 才能解析
const validators = new Map<ContractEndpoint, ReturnType<Ajv2020['compile']>>();

function getValidator(endpoint: ContractEndpoint): ReturnType<Ajv2020['compile']> {
  const cached = validators.get(endpoint);
  if (cached) return cached;
  const spec = stripUnreliableProperties(loadContractSpec()) as SchemaNode;
  spec.$id = SPEC_ID;
  // spec 根节点含 openapi/info 等非 schema 关键字，整文档挂载需关闭 strict
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  ajv.addSchema(spec);
  const validator = ajv.compile({ $ref: `${SPEC_ID}${contractEndpoints[endpoint]}` });
  validators.set(endpoint, validator);
  return validator;
}

/**
 * 校验真实响应是否符合契约。
 * 返回 ajv 错误列表（含全部失败项），通过时返回 null。
 */
export function validateResponse(
  endpoint: ContractEndpoint,
  payload: JsonValue,
): ErrorObject[] | null {
  const validate = getValidator(endpoint);
  return validate(payload) ? null : (validate.errors ?? []);
}
