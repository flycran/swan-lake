// 同步样本到 .reverse/fixtures/。
//   无参数 / --all：按 scripts/reverse/fixtures.json 清单同步（path 条目从仓库复制，url 条目下载）
//   --url <json_url> [--name <画板id>]：抓单个直链（样本直链无需登录态）
//   --cookie <c> --image-id <id> --project-id <pid>：走 API 取最新版本
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { download, FIXTURES_DIR, ROOT } from './lib';

interface FixtureEntry {
  name: string;
  /** 仓库内已有样本 */
  path?: string;
  /** 线上样本直链 */
  url?: string;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

mkdirSync(FIXTURES_DIR, { recursive: true });

const url = arg('url');
const cookie = arg('cookie');

if (process.argv.includes('--all') || (!url && !cookie)) {
  const entries = JSON.parse(
    readFileSync(join(ROOT, 'scripts/reverse/fixtures.json'), 'utf8'),
  ) as FixtureEntry[];
  for (const entry of entries) {
    const dest = join(FIXTURES_DIR, `${entry.name}.json`);
    if (existsSync(dest)) continue;
    if (entry.path) {
      copyFileSync(resolve(ROOT, entry.path), dest);
      console.log(`[fixtures] 复制 ${entry.path} → ${entry.name}.json`);
    } else if (entry.url) {
      download(entry.url, dest);
      JSON.parse(readFileSync(dest, 'utf8'));
      console.log(`[fixtures] 下载 ${entry.name}.json`);
    } else {
      throw new Error(`fixtures.json 条目缺少 path/url：${entry.name}`);
    }
  }
  const total = readdirSync(FIXTURES_DIR).filter((f) => f.endsWith('.json')).length;
  console.log(`[fixtures] 就绪 ${total} 个样本`);
} else if (url) {
  const name =
    arg('name') ??
    url
      .split('/')
      .pop()
      ?.match(/[A-Za-z0-9]{10,}/)?.[0] ??
    'sample';
  const dest = join(FIXTURES_DIR, `${name}.json`);
  download(url, dest);
  JSON.parse(readFileSync(dest, 'utf8'));
  console.log(`[fixtures] 已保存 ${dest}`);
} else if (cookie && arg('image-id') && arg('project-id')) {
  const imageId = arg('image-id') as string;
  const projectId = arg('project-id') as string;
  const qs = new URLSearchParams({ image_id: imageId, project_id: projectId });
  const res = await fetch(`https://lanhuapp.com/api/project/image?${qs}`, {
    headers: { Cookie: cookie },
  });
  if (!res.ok) throw new Error(`API ${res.status}（cookie 失效或无权限）`);
  const body = (await res.json()) as {
    result?: { versions?: Array<{ json_url?: string }> };
    versions?: Array<{ json_url?: string }>;
  };
  const versions = body.result?.versions ?? body.versions ?? [];
  const latest = versions.at(-1);
  if (!latest?.json_url) {
    throw new Error(`响应中无 versions[].json_url: ${JSON.stringify(body).slice(0, 300)}`);
  }
  const dest = join(FIXTURES_DIR, `${imageId}.json`);
  download(latest.json_url, dest);
  JSON.parse(readFileSync(dest, 'utf8'));
  console.log(`[fixtures] 已保存 ${dest}`);
} else {
  const existing = readdirSync(FIXTURES_DIR).map((f) => basename(f, '.json'));
  console.log(`用法:
  清单同步: bun run scripts/reverse/fetch-fixtures.ts [--all]
  单个直链: bun run scripts/reverse/fetch-fixtures.ts --url <json_url> [--name <画板id>]
  走接口:   bun run scripts/reverse/fetch-fixtures.ts --cookie "<c>" --image-id <id> --project-id <pid>
已有样本: ${existing.join(', ')}`);
}
