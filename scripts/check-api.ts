// 重新生成 src/api，任何差异都说明生成目录被手工修改或漏提交了生成结果。
import { spawnSync } from 'node:child_process';

const API_DIR = 'src/api';

function fail(message: string): never {
  console.error(`[check-api] FAIL: ${message}`);
  process.exit(1);
}

const generation = spawnSync('bun', ['run', 'gen:api'], { stdio: 'inherit' });
if (generation.status !== 0) fail(`gen:api 失败（exit=${generation.status}）`);

const status = spawnSync('git', ['status', '--porcelain', '--untracked-files=all', '--', API_DIR], {
  encoding: 'utf8',
});
if (status.status !== 0) fail(`git status 失败（exit=${status.status}）`);

const changes = status.stdout.trim();
if (changes) {
  console.error(changes);
  fail(`${API_DIR} 与 gen:api 生成结果不一致。不要手工修改生成目录；请更新契约后重新生成并提交。`);
}

console.log(`[check-api] PASS: ${API_DIR} 与 gen:api 生成结果一致`);
