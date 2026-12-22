// 差分验证：以蓝湖官方转换器为基准，与自研转换器逐值对拍。
//
// 用法：
//   bun run compare:convert
//
// 基准直接在原始 chunk 上精准加载：chunk 缺失时自动发现/下载，不经过 Wakaru 解包。
// 样本按清单（fixtures.json）驱动，每条目指定 kind 与仓库内样本路径。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cac } from 'cac';
import {
  type ConvertOptions,
  convertDesignSource,
  type DesignSourceKind,
} from '../../src/lanhu/design/convert';
import { deepDiff, ensureConverterChunks, normalizeJSON, ROOT } from '../reverse/lib';
import { PreciseRuntime, resolveConverter } from '../reverse/precise/runtime';

const cli = cac('compare:convert');
cli.help();
// cac 输出 help 后不会自动退出，直接执行的脚本需自行终止
if (cli.parse().options.help) process.exit(0);

const OPTIONS: ConvertOptions = { expandD2cSliceChildren: false };

type ConvertFn = (
  doc: { meta: unknown },
  kind: DesignSourceKind,
  options?: ConvertOptions,
) => unknown;

const entries = JSON.parse(
  readFileSync(resolve(ROOT, 'scripts/reverse/fixtures.json'), 'utf8'),
) as Array<{ name: string; path: string; kind: DesignSourceKind }>;
if (entries.length === 0) {
  console.error('fixtures.json 清单为空');
  process.exit(1);
}

// —— 黑盒：原始 chunk 上精准加载 ——
const { manifest, chunks } = await ensureConverterChunks();
const runtime = new PreciseRuntime();
runtime.load(manifest, chunks);
const converterId = runtime.locateConverter();
const probe = entries[0]!;
const convertGolden = resolveConverter(runtime.require(converterId), {
  doc: JSON.parse(readFileSync(resolve(ROOT, probe.path), 'utf8')),
  kind: probe.kind,
}) as unknown as ConvertFn;

let failed = 0;
for (const entry of entries) {
  const doc = JSON.parse(readFileSync(resolve(ROOT, entry.path), 'utf8'));

  const run = (convert: ConvertFn, label: string): unknown => {
    try {
      return normalizeJSON(convert(doc, entry.kind, OPTIONS));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.log(`FAIL  ${entry.name}: ${label}抛错 — ${msg}`);
      failed++;
      return undefined;
    }
  };

  // 基准现跑现拍；基准抛错说明管道/黑盒损坏（而非自研实现问题）
  const expected = run(convertGolden, '黑盒');
  if (expected === undefined) continue;
  const actual = run(convertDesignSource, '自研实现');
  if (actual === undefined) continue;

  const diffs = deepDiff(expected, actual);
  if (diffs.length === 0) {
    console.log(`PASS  ${entry.name}`);
  } else {
    failed++;
    console.log(
      `FAIL  ${entry.name}: ${diffs.length} 处差异${diffs.length >= 20 ? '（截断）' : ''}`,
    );
    for (const d of diffs.slice(0, 10)) console.log(`      ${d}`);
  }
}

process.exit(failed > 0 ? 1 : 0);
