import { listProjectImages } from '../../src/api';
import { type ContractEndpoint, validateResponse } from './openapi-contract';

const endpoint: ContractEndpoint = 'GET /api/project/images';

const projectId = process.env.CONTRACT_CHECK_PROJECT_ID;
if (!projectId) {
  throw new Error('缺少 CONTRACT_CHECK_PROJECT_ID 环境变量（蓝湖探测项目 id）');
}

const res = await listProjectImages({ query: { project_id: projectId } });
if (res.error) {
  throw new Error(`${endpoint} 请求失败：${String(res.error)}`);
}
const payload = res.data;
if (!payload || payload.code !== '00000') {
  throw new Error(`${endpoint} 返回业务错误，无法校验契约：${payload?.msg ?? '无响应体'}`);
}

const errors = validateResponse(endpoint, payload);
if (errors && errors.length > 0) {
  const report = errors.map((e) => `  ${e.instancePath || '/'} ${e.message ?? ''}`).join('\n');
  throw new Error(`API 契约漂移（${endpoint}）：\n${report}`);
}

console.log(`API 契约校验通过：${endpoint}`);
