import {
  type ContractOperation,
  type ContractSpec,
  enumerateContractOperations,
} from './openapi-contract';

export type ContractCheckStatus = 'passed' | 'failed' | 'skipped' | 'uncovered';

export interface ContractCheckResult {
  endpoint: string;
  status: ContractCheckStatus;
  reason?: string;
  errors?: readonly string[];
}

/** 已完成且通过结构校验的响应，按 operationId 索引，供后续探测派生参数 */
export type ProbePayloads = ReadonlyMap<string, unknown>;

export interface ProbeContext {
  projectId: string;
  payloads: ProbePayloads;
}

export type ProbeResult = { type: 'payload'; payload: unknown } | { type: 'skip'; reason: string };

export interface ContractProbe {
  /** 对应 spec 的 operationId */
  operationId: string;
  run(context: ProbeContext): Promise<ProbeResult>;
}

export interface RunContractCheckOptions {
  spec: ContractSpec;
  probes: readonly ContractProbe[];
  projectId: string;
  /** 校验失败时返回可读错误列表，通过返回 null */
  validate(operation: ContractOperation, payload: unknown): string[] | null;
  onResult?: (result: ContractCheckResult) => void;
}

export interface ContractCheckSummary {
  passed: number;
  failed: number;
  skipped: number;
  uncovered: number;
}

const NO_SCHEMA_REASON = 'spec 未定义 200 application/json 响应 schema，无法做结构校验';
const NO_PROBER_REASON =
  'spec 中存在该接口但尚未注册探测实现（scripts/api-contract/probes.ts），新增接口必须补探测';
const STALE_PROBER_REASON = '探测实现对应的 operationId 不在 spec 中（接口可能已移除或重命名）';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 串行探测 spec 中的全部接口：单个失败只记录，不中断其余接口。
 * 枚举完全来自 spec；没有探测实现的新接口按 uncovered 失败处理，不会被静默漏掉。
 */
export async function runContractCheck(
  options: RunContractCheckOptions,
): Promise<ContractCheckResult[]> {
  const operations = enumerateContractOperations(options.spec);
  const probes = new Map<string, ContractProbe>();
  for (const probe of options.probes) {
    if (probes.has(probe.operationId)) {
      throw new Error(`重复注册探测实现：${probe.operationId}`);
    }
    probes.set(probe.operationId, probe);
  }

  const payloads = new Map<string, unknown>();
  const results: ContractCheckResult[] = [];
  const record = (result: ContractCheckResult): void => {
    results.push(result);
    options.onResult?.(result);
  };

  for (const operation of operations) {
    if (!operation.schemaPointer) {
      record({ endpoint: operation.endpoint, status: 'skipped', reason: NO_SCHEMA_REASON });
      continue;
    }
    if (!operation.operationId) {
      record({
        endpoint: operation.endpoint,
        status: 'uncovered',
        reason: 'spec operation 缺少 operationId，无法匹配探测实现',
      });
      continue;
    }
    const probe = probes.get(operation.operationId);
    if (!probe) {
      record({ endpoint: operation.endpoint, status: 'uncovered', reason: NO_PROBER_REASON });
      continue;
    }
    probes.delete(operation.operationId);

    try {
      const outcome = await probe.run({ projectId: options.projectId, payloads });
      if (outcome.type === 'skip') {
        record({ endpoint: operation.endpoint, status: 'skipped', reason: outcome.reason });
        continue;
      }
      const errors = options.validate(operation, outcome.payload);
      if (errors && errors.length > 0) {
        record({ endpoint: operation.endpoint, status: 'failed', errors });
        continue;
      }
      payloads.set(operation.operationId, outcome.payload);
      record({ endpoint: operation.endpoint, status: 'passed' });
    } catch (error) {
      record({ endpoint: operation.endpoint, status: 'failed', reason: errorMessage(error) });
    }
  }

  for (const probe of probes.values()) {
    record({ endpoint: probe.operationId, status: 'uncovered', reason: STALE_PROBER_REASON });
  }

  return results;
}

export function summarizeContractResults(
  results: readonly ContractCheckResult[],
): ContractCheckSummary {
  const summary: ContractCheckSummary = { passed: 0, failed: 0, skipped: 0, uncovered: 0 };
  for (const result of results) summary[result.status] += 1;
  return summary;
}

/** 跳过不算失败；失败与未覆盖都会让运行返回非零退出码 */
export function isContractCheckSuccessful(summary: ContractCheckSummary): boolean {
  return summary.failed === 0 && summary.uncovered === 0;
}

const STATUS_LABELS: Record<ContractCheckStatus, string> = {
  passed: '通过',
  failed: '失败',
  skipped: '跳过',
  uncovered: '未覆盖',
};

export function formatContractResults(results: readonly ContractCheckResult[]): string[] {
  return results.flatMap((result) => {
    const label = STATUS_LABELS[result.status];
    const line = `[${label}] ${result.endpoint}${result.reason ? ` — ${result.reason}` : ''}`;
    if (!result.errors || result.errors.length === 0) return [line];
    return [line, ...result.errors.map((error) => `    ${error}`)];
  });
}

export function formatContractSummary(summary: ContractCheckSummary): string {
  return `汇总：通过 ${summary.passed} / 失败 ${summary.failed} / 跳过 ${summary.skipped} / 未覆盖 ${summary.uncovered}`;
}
