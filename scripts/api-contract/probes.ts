import {
  getDesignImageInfo,
  getProjectMultiInfo,
  listProductDocuments,
  listProjectImages,
  listProjectSectors,
  storeSchemaRevise,
} from '../../src/api';
import { fetchDesignSource } from '../../src/lanhu/api/fetch';
import type { ContractProbe, ProbeResult } from './contract-runner';
import { isRecord } from './openapi-contract';

/** 单次蓝湖接口探测的超时；设计源 JSON 通常更大，单独放宽 */
export const DEFAULT_PROBE_TIMEOUT_MS = 30_000;
export const DESIGN_JSON_TIMEOUT_MS = 60_000;

const endpoint = {
  listProjectImages: 'GET /api/project/images',
  listProjectSectors: 'GET /api/project/project_sectors',
  getDesignImageInfo: 'GET /api/project/image',
  getProjectMultiInfo: 'GET /api/project/multi_info',
  listProductDocuments: 'GET /api/project/product_documents',
  storeSchemaRevise: 'GET /api/dds/image/store_schema_revise',
  fetchDesignJson: 'GET /FigmaJSON7bd42c79eba4106d62c4588b24bc62e7.json',
} as const;

/** 成功业务码：`"00000"` 为主，product_documents 也观察到数字 0 */
export function isSuccessCode(code: unknown): boolean {
  return code === '00000' || code === 0 || code === '0';
}

/** 非成功业务码的可读描述；成功或缺字段时返回 undefined */
export function businessFailure(payload: unknown): string | undefined {
  if (!isRecord(payload)) return undefined;
  if (isSuccessCode(payload.code)) return undefined;
  const code = payload.code === undefined ? '缺失' : String(payload.code);
  const msg = typeof payload.msg === 'string' && payload.msg.length > 0 ? payload.msg : '无 msg';
  return `业务错误 code=${code} msg=${msg}`;
}

/** /api/project/images → data.images[].id */
export function extractImageIds(payload: unknown): string[] {
  const data = isRecord(payload) && isRecord(payload.data) ? payload.data : null;
  const images = data && Array.isArray(data.images) ? data.images : [];
  return images
    .filter(isRecord)
    .map((image) => image.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
}

/** /api/project/image → result.versions[]（index 0 为最新版本） */
export function extractDesignVersions(payload: unknown): Array<{ id?: string; jsonUrl?: string }> {
  const result = isRecord(payload) && isRecord(payload.result) ? payload.result : null;
  const versions = result && Array.isArray(result.versions) ? result.versions : [];
  return versions.filter(isRecord).map((version) => ({
    id: typeof version.id === 'string' && version.id.length > 0 ? version.id : undefined,
    jsonUrl:
      typeof version.json_url === 'string' && version.json_url.length > 0
        ? version.json_url
        : undefined,
  }));
}

/** /api/project/multi_info → result.images[].latest_version */
export function extractLatestVersionIds(payload: unknown): string[] {
  const result = isRecord(payload) && isRecord(payload.result) ? payload.result : null;
  const images = result && Array.isArray(result.images) ? result.images : [];
  return images
    .filter(isRecord)
    .map((image) => image.latest_version)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
}

/** 探测层依赖的 SDK 调用，抽成接口以便离线测试注入 mock 响应 */
export interface ContractProbeApi {
  listProjectImages(projectId: string, signal: AbortSignal): Promise<unknown>;
  listProjectSectors(projectId: string, signal: AbortSignal): Promise<unknown>;
  getDesignImageInfo(projectId: string, imageId: string, signal: AbortSignal): Promise<unknown>;
  getProjectMultiInfo(projectId: string, signal: AbortSignal): Promise<unknown>;
  listProductDocuments(projectId: string, teamId: string, signal: AbortSignal): Promise<unknown>;
  storeSchemaRevise(versionId: string, signal: AbortSignal): Promise<unknown>;
  fetchDesignJson(jsonUrl: string, signal: AbortSignal): Promise<unknown>;
}

interface SdkResult<T> {
  data?: T;
  error?: unknown;
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (isRecord(error)) {
    const status = error.status;
    const statusText = error.statusText;
    if (status !== undefined) return `${String(status)} ${String(statusText ?? '')}`.trim();
  }
  return String(error);
}

function unwrap<T>(name: string, result: SdkResult<T>): T {
  if (result.error !== undefined && result.error !== null) {
    throw new Error(`${name} 请求失败：${describeError(result.error)}`);
  }
  if (result.data === undefined) {
    throw new Error(`${name} 响应中没有 data`);
  }
  return result.data;
}

export const sdkContractProbeApi: ContractProbeApi = {
  async listProjectImages(projectId, signal) {
    const result = await listProjectImages({ query: { project_id: projectId }, signal });
    return unwrap(endpoint.listProjectImages, result);
  },
  async listProjectSectors(projectId, signal) {
    const result = await listProjectSectors({ query: { project_id: projectId }, signal });
    return unwrap(endpoint.listProjectSectors, result);
  },
  async getDesignImageInfo(projectId, imageId, signal) {
    const result = await getDesignImageInfo({
      query: { project_id: projectId, image_id: imageId },
      signal,
    });
    return unwrap(endpoint.getDesignImageInfo, result);
  },
  async getProjectMultiInfo(projectId, signal) {
    const result = await getProjectMultiInfo({
      query: { project_id: projectId, img_limit: '500', detach: '1' },
      signal,
    });
    return unwrap(endpoint.getProjectMultiInfo, result);
  },
  async listProductDocuments(projectId, teamId, signal) {
    const result = await listProductDocuments({
      query: { project_id: projectId, team_id: teamId },
      signal,
    });
    return unwrap(endpoint.listProductDocuments, result);
  },
  async storeSchemaRevise(versionId, signal) {
    const result = await storeSchemaRevise({ query: { version_id: versionId }, signal });
    return unwrap(endpoint.storeSchemaRevise, result);
  },
  async fetchDesignJson(jsonUrl, signal) {
    const result = await fetchDesignSource(jsonUrl, { signal });
    return unwrap(endpoint.fetchDesignJson, result);
  },
};

export interface CreateContractProbesOptions {
  api?: ContractProbeApi;
  /** team_id 无法从其它响应派生，只能由外部配置；缺省时 product_documents 显式跳过 */
  teamId?: string;
  timeoutMs?: number;
  designJsonTimeoutMs?: number;
}

/** 校验业务码；非成功时抛错（记为失败），调用方需要「跳过」语义时自行判断 */
function expectBusinessSuccess(name: string, payload: unknown): ProbeResult {
  const failure = businessFailure(payload);
  if (failure) throw new Error(`${name} ${failure}，无法观测成功响应结构`);
  return { type: 'payload', payload };
}

/**
 * 探测实现注册表。键是 spec 的 operationId：runner 从 spec 枚举接口后按 operationId 匹配，
 * spec 新增接口却没有实现时会以「未覆盖」失败，不会静默忽略。
 */
export function createContractProbes(options: CreateContractProbesOptions = {}): ContractProbe[] {
  const api = options.api ?? sdkContractProbeApi;
  const teamId = options.teamId;
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const designJsonTimeoutMs = options.designJsonTimeoutMs ?? DESIGN_JSON_TIMEOUT_MS;

  return [
    {
      operationId: 'listProjectImages',
      async run(context) {
        const payload = await api.listProjectImages(
          context.projectId,
          AbortSignal.timeout(timeoutMs),
        );
        return expectBusinessSuccess(endpoint.listProjectImages, payload);
      },
    },
    {
      operationId: 'listProjectSectors',
      async run(context) {
        const payload = await api.listProjectSectors(
          context.projectId,
          AbortSignal.timeout(timeoutMs),
        );
        return expectBusinessSuccess(endpoint.listProjectSectors, payload);
      },
    },
    {
      operationId: 'getDesignImageInfo',
      async run(context) {
        const imageId = extractImageIds(context.payloads.get('listProjectImages'))[0];
        if (!imageId) {
          return {
            type: 'skip',
            reason: '上游 GET /api/project/images 未返回任何画板，无法派生 image_id',
          };
        }
        const payload = await api.getDesignImageInfo(
          context.projectId,
          imageId,
          AbortSignal.timeout(timeoutMs),
        );
        return expectBusinessSuccess(endpoint.getDesignImageInfo, payload);
      },
    },
    {
      operationId: 'getProjectMultiInfo',
      async run(context) {
        const payload = await api.getProjectMultiInfo(
          context.projectId,
          AbortSignal.timeout(timeoutMs),
        );
        return expectBusinessSuccess(endpoint.getProjectMultiInfo, payload);
      },
    },
    {
      operationId: 'listProductDocuments',
      async run(context) {
        if (!teamId) {
          return {
            type: 'skip',
            reason:
              'spec 要求必填 team_id，且无法从其它接口响应派生；设置 CONTRACT_CHECK_TEAM_ID 后可探测',
          };
        }
        const payload = await api.listProductDocuments(
          context.projectId,
          teamId,
          AbortSignal.timeout(timeoutMs),
        );
        return expectBusinessSuccess(endpoint.listProductDocuments, payload);
      },
    },
    {
      operationId: 'storeSchemaRevise',
      async run(context) {
        const versionId =
          extractDesignVersions(context.payloads.get('getDesignImageInfo'))
            .map((version) => version.id)
            .find((id): id is string => id !== undefined) ??
          extractLatestVersionIds(context.payloads.get('getProjectMultiInfo'))[0];
        if (!versionId) {
          return {
            type: 'skip',
            reason:
              '无法从上游响应派生 version_id（versions[].id / images[].latest_version 均为空）',
          };
        }
        const payload = await api.storeSchemaRevise(versionId, AbortSignal.timeout(timeoutMs));
        const failure = businessFailure(payload);
        if (failure) {
          return {
            type: 'skip',
            reason: `${failure}（该版本可能没有 DDS schema，无法观测成功响应）`,
          };
        }
        return { type: 'payload', payload };
      },
    },
    {
      operationId: 'fetchDesignJson',
      async run(context) {
        const jsonUrl = extractDesignVersions(context.payloads.get('getDesignImageInfo'))
          .map((version) => version.jsonUrl)
          .find((url): url is string => url !== undefined);
        if (!jsonUrl) {
          return {
            type: 'skip',
            reason:
              '上游 GET /api/project/image 未返回 versions[].json_url（动态签名 URL），无法探测',
          };
        }
        const payload = await api.fetchDesignJson(
          jsonUrl,
          AbortSignal.timeout(designJsonTimeoutMs),
        );
        return { type: 'payload', payload };
      },
    },
  ];
}
