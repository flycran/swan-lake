// 用黑盒转换器对全部 fixtures 生成期望输出：.reverse/expected/<画板id>.json
// 用法：bun run scripts/reverse/generate-expected.ts
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { EXPECTED_DIR, FIXTURES_DIR, loadGoldenConverter, normalizeJSON, ROOT } from './lib';

interface FixtureEntry {
  name: string;
  /** 仓库内样本路径 */
  path: string;
  /** 转换源格式，对应蓝湖调用 convert(doc, kind, ...) */
  kind: string;
}

// 清单是唯一事实来源：样本同步与生成期望都按它驱动
const entries = JSON.parse(
  readFileSync(join(ROOT, 'scripts/reverse/fixtures.json'), 'utf8'),
) as FixtureEntry[];
if (entries.length === 0) {
  console.error('fixtures.json 清单为空');
  process.exit(1);
}

const convert = loadGoldenConverter();

// 与蓝湖前端调用一致：expandD2cSliceChildren 默认关闭
const OPTIONS = { expandD2cSliceChildren: false };

mkdirSync(FIXTURES_DIR, { recursive: true });
mkdirSync(EXPECTED_DIR, { recursive: true });

for (const entry of entries) {
  const dest = join(FIXTURES_DIR, `${entry.name}.json`);
  if (!existsSync(dest)) {
    copyFileSync(resolve(ROOT, entry.path), dest);
    console.log(`[fixtures] 复制 ${entry.path} → ${entry.name}.json`);
  }
  const doc = JSON.parse(readFileSync(dest, 'utf8'));
  const out = convert(doc, entry.kind, OPTIONS) as { info: unknown[] };
  // JSON 往返：与差分基准同一表示（NaN→null 等）
  writeFileSync(
    join(EXPECTED_DIR, `${entry.name}.json`),
    `${JSON.stringify(normalizeJSON(out), null, 2)}\n`,
  );
  console.log(`[expected] ${entry.name} (${entry.kind}): info ${out.info.length} 条`);
}
