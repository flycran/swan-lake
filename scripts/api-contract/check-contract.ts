import {
  getDesignImageInfo,
  getProjectMultiInfo,
  listProductDocuments,
  listProjectImages,
  listProjectSectors,
  listTeamProjects,
  listUserTeams,
  storeSchemaRevise,
} from '../../src/api';
import type { RequestResult } from '../../src/api/client';
import { formatValidationError, validateResponse } from './openapi-contract';

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`缺少 ${name} 环境变量`);
    process.exit(1);
  }
  return value;
}

requireEnv('LANHU_COOKIE');
const projectId = requireEnv('CONTRACT_CHECK_PROJECT_ID');
const imageId = requireEnv('CONTRACT_CHECK_IMAGE_ID');
const teamId = requireEnv('CONTRACT_CHECK_TEAM_ID');
const versionId = requireEnv('CONTRACT_CHECK_VERSION_ID');

type ApiCall = () => RequestResult<{ 200: { code: string | number; msg: string } }, unknown, true>;

const calls: ApiCall[] = [
  () => listProjectImages({ query: { project_id: projectId }, throwOnError: true }),
  () => listProjectSectors({ query: { project_id: projectId }, throwOnError: true }),
  () =>
    getDesignImageInfo({
      query: { project_id: projectId, image_id: imageId },
      throwOnError: true,
    }),
  () =>
    getProjectMultiInfo({
      query: { project_id: projectId, img_limit: '500', detach: '1' },
      throwOnError: true,
    }),
  () =>
    listProductDocuments({ query: { project_id: projectId, team_id: teamId }, throwOnError: true }),
  () => listUserTeams({ query: { need_open_related: 'true' }, throwOnError: true }),
  () => listTeamProjects({ body: { tenantId: teamId, parentId: 0 }, throwOnError: true }),
  () => storeSchemaRevise({ query: { version_id: versionId }, throwOnError: true }),
];

let failed = false;

for (const call of calls) {
  let endpoint = '(未知接口)';
  try {
    const result = await call();
    const request = result.request;
    endpoint = `${request.method} ${new URL(request.url).pathname}`;
    const errors = validateResponse(request, result.data);
    if (errors && errors.length > 0) {
      failed = true;
      console.log(`[失败] ${endpoint}`);
      for (const error of errors) console.log(`    ${formatValidationError(error)}`);
    } else {
      console.log(`[通过] ${endpoint}`);
    }
  } catch (error) {
    failed = true;
    console.log(`[失败] ${endpoint} — ${error instanceof Error ? error.message : String(error)}`);
  }
}

process.exitCode = failed ? 1 : 0;
