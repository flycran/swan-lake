// 用黑盒转换器对全部 fixtures 生成期望输出：.reverse/expected/<画板id>.json
// 用法：bun run scripts/reverse/generate-expected.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXPECTED_DIR, FIXTURES_DIR, loadGoldenConverter, normalizeJSON } from './lib';

const convert = loadGoldenConverter();

// 与蓝湖前端调用一致：expandD2cSliceChildren 默认关闭
const OPTIONS = { expandD2cSliceChildren: false };

const fixtures = readdirSync(FIXTURES_DIR).filter((f) => f.endsWith('.json'));
if (fixtures.length === 0) {
  console.error(
    'fixtures 目录为空，先放置样本：bun run scripts/reverse/fetch-fixtures.ts --url <json_url>',
  );
  process.exit(1);
}

mkdirSync(EXPECTED_DIR, { recursive: true });

for (const file of fixtures) {
  const doc = JSON.parse(readFileSync(join(FIXTURES_DIR, file), 'utf8'));
  const out = convert(doc, 'd2c-figma', OPTIONS) as { info: unknown[] };
  // JSON 往返：与差分基准同一表示（NaN→null 等）
  const name = file.replace(/\.json$/, '');
  writeFileSync(
    join(EXPECTED_DIR, `${name}.json`),
    `${JSON.stringify(normalizeJSON(out), null, 2)}\n`,
  );
  console.log(`[expected] ${name}: info ${out.info.length} 条`);
}
