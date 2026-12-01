import { describe, expect, it } from 'vitest';
import {
  type ContractCheckResult,
  type ContractProbe,
  formatContractResults,
  formatContractSummary,
  isContractCheckSuccessful,
  runContractCheck,
  summarizeContractResults,
} from './contract-runner';

const spec = {
  paths: {
    '/api/alpha': {
      get: {
        operationId: 'alpha',
        responses: { '200': { content: { 'application/json': { schema: { type: 'object' } } } } },
      },
    },
    '/api/beta': {
      get: {
        operationId: 'beta',
        responses: { '200': { content: { 'application/json': { schema: { type: 'object' } } } } },
      },
    },
    '/api/gamma': {
      get: {
        operationId: 'gamma',
        responses: { '200': { description: '无 json schema' } },
      },
    },
    '/api/delta': {
      get: {
        operationId: 'delta',
        responses: { '200': { content: { 'application/json': { schema: { type: 'object' } } } } },
      },
    },
    '/api/epsilon': {
      post: {
        operationId: 'epsilon',
        responses: { '200': { content: { 'application/json': { schema: { type: 'object' } } } } },
      },
    },
  },
};

const pass = (operationId: string, payload: unknown = { ok: true }): ContractProbe => ({
  operationId,
  async run() {
    return { type: 'payload', payload };
  },
});

async function run(probes: readonly ContractProbe[]) {
  return runContractCheck({
    spec,
    probes,
    projectId: 'fixture-project',
    validate: () => null,
  });
}

describe('runContractCheck', () => {
  it('按 spec 顺序分类通过 / 失败 / 跳过 / 未覆盖，且失败不中断后续接口', async () => {
    const probes: ContractProbe[] = [
      pass('alpha'),
      {
        operationId: 'beta',
        async run() {
          throw new Error('beta boom');
        },
      },
      {
        operationId: 'epsilon',
        async run() {
          return { type: 'skip', reason: '缺少派生参数' };
        },
      },
    ];

    const results = await run(probes);
    expect(results.map((result) => [result.endpoint, result.status])).toEqual([
      ['GET /api/alpha', 'passed'],
      ['GET /api/beta', 'failed'],
      ['GET /api/gamma', 'skipped'],
      ['GET /api/delta', 'uncovered'],
      ['POST /api/epsilon', 'skipped'],
    ]);
    expect(results[1]?.reason).toBe('beta boom');
    expect(results[2]?.reason).toMatch(/200 application\/json/);
    expect(results[3]?.reason).toMatch(/尚未注册探测实现/);
    expect(results[4]?.reason).toBe('缺少派生参数');
  });

  it('校验失败时记录可读错误', async () => {
    const results = await runContractCheck({
      spec,
      probes: [pass('alpha')],
      projectId: 'fixture-project',
      validate: () => ['/data missing'],
    });
    const alpha = results.find((result) => result.endpoint === 'GET /api/alpha');
    expect(alpha).toMatchObject({ status: 'failed', errors: ['/data missing'] });
  });

  it('仅把通过校验的响应放进上下文，供后续探测派生参数', async () => {
    const seen: unknown[] = [];
    const results = await run([
      pass('alpha', { derived: 'id-1' }),
      {
        operationId: 'beta',
        async run(context) {
          seen.push(context.payloads.get('alpha'));
          return { type: 'payload', payload: {} };
        },
      },
    ]);
    expect(seen).toEqual([{ derived: 'id-1' }]);
    expect(results[1]?.status).toBe('passed');
  });

  it('spec 中已移除但仍有探测实现的 operationId 作为未覆盖报出', async () => {
    const results = await run([pass('ghost')]);
    expect(results.at(-1)).toMatchObject({
      endpoint: 'ghost',
      status: 'uncovered',
    });
    expect(results.at(-1)?.reason).toMatch(/不在 spec 中/);
  });

  it('重复注册 operationId 直接报错', async () => {
    await expect(run([pass('alpha'), pass('alpha')])).rejects.toThrowError(/重复注册/);
  });

  it('缺少 operationId 的 spec operation 不能静默通过', async () => {
    const results = await runContractCheck({
      spec: {
        paths: {
          '/api/no-id': {
            get: {
              responses: {
                '200': { content: { 'application/json': { schema: { type: 'object' } } } },
              },
            },
          },
        },
      },
      probes: [],
      projectId: 'fixture-project',
      validate: () => null,
    });
    expect(results).toEqual([
      {
        endpoint: 'GET /api/no-id',
        status: 'uncovered',
        reason: 'spec operation 缺少 operationId，无法匹配探测实现',
      },
    ]);
  });

  it('onResult 按执行顺序逐条回调', async () => {
    const observed: ContractCheckResult[] = [];
    await runContractCheck({
      spec,
      probes: [pass('alpha')],
      projectId: 'fixture-project',
      validate: () => null,
      onResult: (result) => observed.push(result),
    });
    expect(observed.map((result) => result.endpoint)).toEqual([
      'GET /api/alpha',
      'GET /api/beta',
      'GET /api/gamma',
      'GET /api/delta',
      'POST /api/epsilon',
    ]);
  });
});

describe('summarizeContractResults', () => {
  it('统计各状态数量，跳过不影响成功判定，失败与未覆盖则失败', () => {
    const onlySkipped = summarizeContractResults([
      { endpoint: 'a', status: 'skipped' },
      { endpoint: 'b', status: 'passed' },
    ]);
    expect(onlySkipped).toEqual({ passed: 1, failed: 0, skipped: 1, uncovered: 0 });
    expect(isContractCheckSuccessful(onlySkipped)).toBe(true);

    expect(
      isContractCheckSuccessful(summarizeContractResults([{ endpoint: 'c', status: 'uncovered' }])),
    ).toBe(false);
    expect(
      isContractCheckSuccessful(summarizeContractResults([{ endpoint: 'd', status: 'failed' }])),
    ).toBe(false);
  });
});

describe('格式化输出', () => {
  it('逐条输出状态、原因与校验错误', () => {
    expect(
      formatContractResults([
        { endpoint: 'GET /api/a', status: 'passed' },
        { endpoint: 'GET /api/b', status: 'failed', errors: ['/data 类型不符'] },
        { endpoint: 'GET /api/c', status: 'skipped', reason: '缺少 team_id' },
      ]),
    ).toEqual([
      '[通过] GET /api/a',
      '[失败] GET /api/b',
      '    /data 类型不符',
      '[跳过] GET /api/c — 缺少 team_id',
    ]);
  });

  it('汇总行包含四项计数', () => {
    expect(formatContractSummary({ passed: 3, failed: 1, skipped: 2, uncovered: 1 })).toBe(
      '汇总：通过 3 / 失败 1 / 跳过 2 / 未覆盖 1',
    );
  });
});
