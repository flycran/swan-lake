import { describe, expect, it } from 'vitest';
import type { ProbePayloads } from './contract-runner';
import { enumerateContractOperations, loadContractSpec } from './openapi-contract';
import {
  businessFailure,
  type ContractProbeApi,
  createContractProbes,
  extractDesignVersions,
  extractImageIds,
  extractLatestVersionIds,
  isSuccessCode,
} from './probes';

const envelope = (payload: Record<string, unknown>, code: unknown = '00000') => ({
  code,
  msg: code === '00000' ? 'ok' : 'failed',
  ...payload,
});

const imagesResponse = envelope({ data: { images: [{ id: 'img-1' }] } });
const designResponse = envelope({
  result: {
    versions: [
      { id: 'ver-1', json_url: 'https://lanhuapp.com/design.json?sign=abc' },
      { id: 'ver-0', json_url: 'https://lanhuapp.com/old.json?sign=def' },
    ],
  },
});
const multiInfoResponse = envelope({
  result: { images: [{ id: 'img-1', latest_version: 'ver-2' }] },
});

interface FakeApi {
  api: ContractProbeApi;
  calls: Array<{ method: string; args: unknown[] }>;
}

function createFakeApi(responses: Record<string, unknown> = {}): FakeApi {
  const calls: FakeApi['calls'] = [];
  const record = (method: string, ...args: unknown[]): unknown => {
    calls.push({ method, args });
    return responses[method];
  };
  const api: ContractProbeApi = {
    async listProjectImages(projectId) {
      return record('listProjectImages', projectId);
    },
    async listProjectSectors(projectId) {
      return record('listProjectSectors', projectId);
    },
    async getDesignImageInfo(projectId, imageId) {
      return record('getDesignImageInfo', projectId, imageId);
    },
    async getProjectMultiInfo(projectId) {
      return record('getProjectMultiInfo', projectId);
    },
    async listProductDocuments(projectId, teamId) {
      return record('listProductDocuments', projectId, teamId);
    },
    async storeSchemaRevise(versionId) {
      return record('storeSchemaRevise', versionId);
    },
    async fetchDesignJson(jsonUrl) {
      return record('fetchDesignJson', jsonUrl);
    },
  };
  return { api, calls };
}

function probe(probes: ReturnType<typeof createContractProbes>, operationId: string) {
  const found = probes.find((item) => item.operationId === operationId);
  if (!found) throw new Error(`缺少探测实现：${operationId}`);
  return found;
}

function context(payloads: Record<string, unknown> = {}): {
  projectId: string;
  payloads: ProbePayloads;
} {
  return { projectId: 'project-1', payloads: new Map(Object.entries(payloads)) };
}

describe('业务码与响应派生', () => {
  it('识别成功码：字符串 00000 与数字 0', () => {
    expect(isSuccessCode('00000')).toBe(true);
    expect(isSuccessCode(0)).toBe(true);
    expect(isSuccessCode('0')).toBe(true);
    expect(isSuccessCode('10009')).toBe(false);
    expect(isSuccessCode(undefined)).toBe(false);
  });

  it('业务失败包含 code 与 msg，成功或无 code 时返回 undefined', () => {
    expect(businessFailure(envelope({}, '10009'))).toBe('业务错误 code=10009 msg=failed');
    expect(businessFailure({ code: '10009' })).toBe('业务错误 code=10009 msg=无 msg');
    expect(businessFailure(envelope({}))).toBeUndefined();
    expect(businessFailure({ code: 0 })).toBeUndefined();
    expect(businessFailure(null)).toBeUndefined();
  });

  it('从真实响应结构派生 image_id / version_id / json_url，忽略脏数据', () => {
    expect(extractImageIds(imagesResponse)).toEqual(['img-1']);
    expect(extractImageIds({ data: { images: [{ id: 1 }, { id: 'ok' }, null] } })).toEqual(['ok']);
    expect(extractImageIds({ data: {} })).toEqual([]);
    expect(extractImageIds(undefined)).toEqual([]);

    expect(extractDesignVersions(designResponse)).toEqual([
      { id: 'ver-1', jsonUrl: 'https://lanhuapp.com/design.json?sign=abc' },
      { id: 'ver-0', jsonUrl: 'https://lanhuapp.com/old.json?sign=def' },
    ]);
    expect(extractDesignVersions({ result: { versions: [{ id: '', json_url: 42 }] } })).toEqual([
      { id: undefined, jsonUrl: undefined },
    ]);
    expect(extractDesignVersions(null)).toEqual([]);

    expect(extractLatestVersionIds(multiInfoResponse)).toEqual(['ver-2']);
    expect(extractLatestVersionIds({ result: { images: [{ latest_version: 42 }] } })).toEqual([]);
  });
});

describe('createContractProbes', () => {
  it('串联真实响应派生参数，逐个调用对应 SDK 接口', async () => {
    const fake = createFakeApi({
      listProjectImages: imagesResponse,
      listProjectSectors: envelope({ data: { sectors: [] } }),
      getDesignImageInfo: designResponse,
      getProjectMultiInfo: multiInfoResponse,
      listProductDocuments: envelope({ data: { resources: [] } }, 0),
      storeSchemaRevise: envelope({ data: { data_resource_url: 'https://oss/schema.json' } }),
      fetchDesignJson: { meta: { host: { name: 'figma' } }, artboard: {} },
    });
    const probes = createContractProbes({ api: fake.api, teamId: 'team-1' });

    const payloads: Record<string, unknown> = {};
    const results: Record<string, unknown> = {};
    for (const operationId of [
      'listProjectImages',
      'listProjectSectors',
      'getDesignImageInfo',
      'getProjectMultiInfo',
      'listProductDocuments',
      'storeSchemaRevise',
      'fetchDesignJson',
    ]) {
      const outcome = await probe(probes, operationId).run(context(payloads));
      results[operationId] = outcome;
      if (outcome.type === 'payload') payloads[operationId] = outcome.payload;
    }

    expect(Object.values(results).map((outcome) => (outcome as { type: string }).type)).toEqual(
      Array(7).fill('payload'),
    );
    expect(fake.calls).toEqual([
      { method: 'listProjectImages', args: ['project-1'] },
      { method: 'listProjectSectors', args: ['project-1'] },
      { method: 'getDesignImageInfo', args: ['project-1', 'img-1'] },
      { method: 'getProjectMultiInfo', args: ['project-1'] },
      { method: 'listProductDocuments', args: ['project-1', 'team-1'] },
      { method: 'storeSchemaRevise', args: ['ver-1'] },
      { method: 'fetchDesignJson', args: ['https://lanhuapp.com/design.json?sign=abc'] },
    ]);
  });

  it('缺少 team_id 时 product_documents 显式跳过且不发起请求', async () => {
    const fake = createFakeApi();
    const probes = createContractProbes({ api: fake.api });
    const outcome = await probe(probes, 'listProductDocuments').run(context());
    expect(outcome).toEqual({
      type: 'skip',
      reason:
        'spec 要求必填 team_id，且无法从其它接口响应派生；设置 CONTRACT_CHECK_TEAM_ID 后可探测',
    });
    expect(fake.calls).toEqual([]);
  });

  it('上游没有画板时依赖接口跳过并说明原因', async () => {
    const fake = createFakeApi({ listProjectImages: envelope({ data: { images: [] } }) });
    const probes = createContractProbes({ api: fake.api });

    const image = await probe(probes, 'getDesignImageInfo').run(
      context({ listProjectImages: envelope({ data: { images: [] } }) }),
    );
    expect(image).toEqual({
      type: 'skip',
      reason: '上游 GET /api/project/images 未返回任何画板，无法派生 image_id',
    });

    const designJson = await probe(probes, 'fetchDesignJson').run(context());
    expect(designJson.type).toBe('skip');
    expect(fake.calls).toEqual([]);
  });

  it('无法派生 version_id 时 store_schema_revise 跳过；DDS 业务错误也按跳过处理', async () => {
    const noVersionApi = createFakeApi();
    const noVersionProbes = createContractProbes({ api: noVersionApi.api });
    const noVersion = await probe(noVersionProbes, 'storeSchemaRevise').run(context());
    expect(noVersion).toEqual({
      type: 'skip',
      reason: '无法从上游响应派生 version_id（versions[].id / images[].latest_version 均为空）',
    });

    const errorApi = createFakeApi({
      storeSchemaRevise: envelope({}, '10009'),
    });
    const errorProbes = createContractProbes({ api: errorApi.api });
    const businessError = await probe(errorProbes, 'storeSchemaRevise').run(
      context({
        getDesignImageInfo: designResponse,
      }),
    );
    expect(businessError.type).toBe('skip');
    expect((businessError as { reason: string }).reason).toContain('业务错误 code=10009');
  });

  it('design/image 版本缺少 id 时回退到 multi_info.latest_version', async () => {
    const fake = createFakeApi({
      storeSchemaRevise: envelope({ data: { data_resource_url: 'https://oss/schema.json' } }),
    });
    const probes = createContractProbes({ api: fake.api });
    await probe(probes, 'storeSchemaRevise').run(
      context({
        getDesignImageInfo: envelope({ result: { versions: [{ json_url: 'https://x' }] } }),
        getProjectMultiInfo: multiInfoResponse,
      }),
    );
    expect(fake.calls).toEqual([{ method: 'storeSchemaRevise', args: ['ver-2'] }]);
  });

  it('根接口业务错误抛错（记为失败），不会被当成通过', async () => {
    const fake = createFakeApi({ listProjectImages: envelope({}, '10009') });
    const probes = createContractProbes({ api: fake.api });
    await expect(probe(probes, 'listProjectImages').run(context())).rejects.toThrowError(
      /业务错误 code=10009/,
    );
  });

  it('SDK 返回 error 时抛出请求失败，携带可读原因', async () => {
    const api = {
      ...createFakeApi().api,
      async listProjectImages() {
        throw new Error('HTTP 418');
      },
    };
    const probes = createContractProbes({ api });
    await expect(probe(probes, 'listProjectImages').run(context())).rejects.toThrowError(
      'HTTP 418',
    );
  });

  it('仓库 spec 中每个 operation 都有探测实现，且没有过期实现', () => {
    const specIds = new Set(
      enumerateContractOperations(loadContractSpec())
        .map((operation) => operation.operationId)
        .filter((id): id is string => id !== undefined),
    );
    const probeIds = new Set(createContractProbes({}).map((item) => item.operationId));
    expect([...specIds].filter((id) => !probeIds.has(id))).toEqual([]);
    expect([...probeIds].filter((id) => !specIds.has(id))).toEqual([]);
  });
});
