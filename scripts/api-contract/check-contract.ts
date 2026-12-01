import {
  formatContractResults,
  formatContractSummary,
  isContractCheckSuccessful,
  runContractCheck,
  summarizeContractResults,
} from './contract-runner';
import {
  createContractValidator,
  formatValidationError,
  loadContractSpec,
} from './openapi-contract';
import { createContractProbes } from './probes';

const projectId = process.env.CONTRACT_CHECK_PROJECT_ID?.trim();
if (!projectId) {
  console.error('缺少 CONTRACT_CHECK_PROJECT_ID 环境变量（蓝湖探测项目 id）');
  process.exit(1);
}

if (!process.env.LANHU_COOKIE?.trim()) {
  console.error('缺少 LANHU_COOKIE 环境变量，无法发起真实探测');
  process.exit(1);
}

const spec = loadContractSpec();
const validator = createContractValidator(spec);
const probes = createContractProbes({
  teamId: process.env.CONTRACT_CHECK_TEAM_ID?.trim() || undefined,
});

console.log('开始 API 契约探测（接口清单自动枚举自 OpenAPI spec，串行执行）');

const results = await runContractCheck({
  spec,
  probes,
  projectId,
  validate(operation, payload) {
    const errors = validator(operation, payload);
    return errors?.map(formatValidationError) ?? null;
  },
  onResult(result) {
    // 逐条实时输出，长探测途中也能看到进度
    for (const line of formatContractResults([result])) console.log(line);
  },
});

const summary = summarizeContractResults(results);
const uncovered = results.filter(
  (result) => result.status === 'skipped' || result.status === 'uncovered',
);
if (uncovered.length > 0) {
  console.log('未覆盖 / 跳过清单：');
  for (const line of formatContractResults(uncovered)) console.log(`  ${line}`);
}
console.log(formatContractSummary(summary));

if (!isContractCheckSuccessful(summary)) {
  process.exitCode = 1;
}
