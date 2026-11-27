// 差分验证：以蓝湖黑盒官方转换器的现跑输出为基准，与自研转换器逐值对拍。
//
// 用法：
//   bun run reverse:diff
//
// 黑盒自动就绪：Wakaru 产物缺失时自动构建（发现/下载 chunk → 解包 → 定位转换器），
// 经 bun plugin 兼容层直接加载原始产物。基准不落盘：黑盒是纯函数，现跑现拍。
// 样本按清单（fixtures.json）驱动，每条目指定 kind 与仓库内样本路径。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cac } from 'cac';
import {
  convertDesignSource,
  type ConvertOptions,
  type DesignSourceKind,
} from '../../src/lanhu/design-convert';
import {
  deepDiff,
  ensureBlackbox,
  loadConverter,
  normalizeJSON,
  ROOT,
} from './lib';

const cli = cac('reverse:diff');
cli.help();
// cac 输出 help 后不会自动退出，直接执行的脚本需自行终止
if (cli.parse().options.help) process.exit(0);

const converterPath = await ensureBlackbox();
const convertGolden = await loadConverter(converterPath);
const OPTIONS: ConvertOptions = { expandD2cSliceChildren: false };

const entries = JSON.parse(
  readFileSync(resolve(ROOT, 'scripts/reverse/fixtures.json'), 'utf8'),
) as Array<{ name: string; path: string; kind: DesignSourceKind }>;
if (entries.length === 0) {
  console.error('fixtures.json 清单为空');
  process.exit(1);
}

let failed = 0;
for (const entry of entries) {
  const doc = JSON.parse(readFileSync(resolve(ROOT, entry.path), 'utf8'));

  const run = (convert: typeof convertGolden, label: string): unknown => {
    try {
      return normalizeJSON(convert(doc, entry.kind, OPTIONS));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.log(`FAIL  ${entry.name}: ${label}抛错 — ${msg}`);
      failed++;
      return undefined;
    }
  };

  // 黑盒基准现跑现拍；黑盒抛错说明管道/黑盒损坏（而非自研实现问题）
  const expected = run(convertGolden, '黑盒');
  if (expected === undefined) continue;
  const actual = run(convertDesignSource, '自研实现');
  if (actual === undefined) continue;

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
