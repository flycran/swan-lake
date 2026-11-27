// 差分验证：对每个 fixture，运行被测实现并与黑盒期望输出 deep-equal。
//
// 用法：
//   bun run scripts/reverse/diff.ts --impl <实现模块路径>:<导出名>
// 示例：
//   bun run scripts/reverse/diff.ts --impl src/lanhu/design-convert.ts:convertDesignSource
//   bun run scripts/reverse/diff.ts --impl golden     # 黑盒自指对拍（验证管道本身）
//
// 实现模块需导出与蓝湖调用一致的签名：convert(doc, kind, options) → 内部模型。
// fixtures 按清单（fixtures.json）驱动，每条目指定 kind。
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cac } from 'cac';
import {
  deepDiff,
  EXPECTED_DIR,
  FIXTURES_DIR,
  loadGoldenConverter,
  normalizeJSON,
  ROOT,
} from './lib';

type Convert = (doc: unknown, kind: string, options?: unknown) => unknown;

interface FixtureEntry {
  name: string;
  path: string;
  kind: string;
}

const cli = cac('reverse:diff');
cli
  .option('--impl <spec>', '被测实现 <模块路径>:<导出名>；golden = 黑盒自指对拍（验证管道本身）')
  .help();
// cac 输出 help 后不会自动退出，直接执行的脚本需自行终止
const { help, impl } = cli.parse().options;
if (help) process.exit(0);
const implArg = impl as string | undefined;
if (!implArg) {
  console.error('缺少 --impl <模块路径>:<导出名>');
  process.exit(1);
}

// 解析实现：golden = 黑盒自指；否则 import 用户模块
let convert: Convert;
if (implArg === 'golden') {
  convert = loadGoldenConverter() as Convert;
} else {
  const [modPath = '', exportName = 'convert'] = implArg.split(':');
  const abs = resolve(modPath);
  const mod = (await import(abs)) as Record<string, unknown>;
  const fn = mod[exportName];
  if (typeof fn !== 'function') {
    console.error(`模块 ${abs} 未导出函数 ${exportName}`);
    process.exit(1);
  }
  convert = fn as Convert;
}

const OPTIONS = { expandD2cSliceChildren: false };

const entries = JSON.parse(
  readFileSync(join(ROOT, 'scripts/reverse/fixtures.json'), 'utf8'),
) as FixtureEntry[];
if (entries.length === 0) {
  console.error('fixtures.json 清单为空');
  process.exit(1);
}

let failed = 0;
for (const entry of entries) {
  const expectedPath = join(EXPECTED_DIR, `${entry.name}.json`);
  if (!existsSync(expectedPath)) {
    console.log(`SKIP  ${entry.name}: 无期望输出（先跑 generate-expected）`);
    continue;
  }
  const fixturePath = join(FIXTURES_DIR, `${entry.name}.json`);
  if (!existsSync(fixturePath)) {
    console.log(`SKIP  ${entry.name}: 无样本（先跑 generate-expected）`);
    continue;
  }
  const doc = JSON.parse(readFileSync(fixturePath, 'utf8'));
  const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
  let actual: unknown;
  try {
    actual = normalizeJSON(convert(doc, entry.kind, OPTIONS));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.log(`FAIL  ${entry.name}: 实现抛错 — ${msg}`);
    failed++;
    continue;
  }
  const diffs = deepDiff(expected, actual);
  if (diffs.length === 0) {
    console.log(`PASS  ${entry.name}`);
  } else {
    failed++;
    console.log(`FAIL  ${entry.name}: ${diffs.length} 处差异${diffs.length >= 20 ? '（截断）' : ''}`);
    for (const d of diffs.slice(0, 10)) console.log(`      ${d}`);
  }
}

process.exit(failed > 0 ? 1 : 0);
