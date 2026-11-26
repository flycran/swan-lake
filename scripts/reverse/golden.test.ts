// 蓝湖转换器差分一致性测试。不进主测试集（vitest.config.ts 不含本文件，见 vitest.golden.config.ts），
// 因此 CI 与 `bun run test` 永不加载；只在本机手动运行。
//
// 运行：
//   bun run reverse:build-golden && bun run reverse:generate-expected   # 一次性准备
//   bun run test:golden                                                # 默认实现对拍
//   GOLDEN_IMPL=src/lanhu/x.ts:convertDesignSource bun run test:golden  # 指定实现
//
// 管道自检（黑盒 vs 黑盒，不代表实现就绪）用 `bun run reverse:diff --impl golden`。
//
// 未设 RUN_GOLDEN=1 → 整体 skip；设了但前置缺失 → 失败（不静默跳过）。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { deepDiff, EXPECTED_DIR, FIXTURES_DIR, normalizeJSON, ROOT } from './lib';

const RUN_GOLDEN = process.env.RUN_GOLDEN === '1';
const implSpec = process.env.GOLDEN_IMPL ?? 'src/lanhu/design-convert.ts:convertDesignSource';

type Convert = (doc: unknown, kind: string, options?: unknown) => unknown;

async function resolveImpl(): Promise<Convert> {
  const [implPath = '', exportName = 'convert'] = implSpec.split(':');
  const abs = resolve(ROOT, implPath);
  if (!existsSync(abs)) throw new Error(`被测实现不存在: ${implPath}（GOLDEN_IMPL=${implSpec}）`);
  const mod = (await import(abs)) as Record<string, unknown>;
  const fn = mod[exportName];
  if (typeof fn !== 'function') throw new Error(`模块 ${implPath} 未导出函数 ${exportName}`);
  return fn as Convert;
}

describe.skipIf(!RUN_GOLDEN)('蓝湖 d2c 转换器差分一致性', () => {
  it('被测实现输出与蓝湖黑盒期望逐值一致', async () => {
    if (!existsSync(FIXTURES_DIR))
      throw new Error('缺 fixtures：先跑 bun run reverse:build-golden');
    const fixtures = readdirSync(FIXTURES_DIR).filter((f) => f.endsWith('.json'));
    if (fixtures.length === 0) throw new Error('fixtures 为空：先跑 reverse:fetch-fixtures');
    const missing = fixtures.filter((f) => !existsSync(join(EXPECTED_DIR, f)));
    if (missing.length > 0) {
      throw new Error(
        `缺期望输出（${missing.join(', ')}）：先跑 bun run reverse:generate-expected`,
      );
    }

    const convert = await resolveImpl();
    for (const file of fixtures) {
      const name = file.replace(/\.json$/, '');
      const doc = JSON.parse(readFileSync(join(FIXTURES_DIR, file), 'utf8'));
      const expected = JSON.parse(readFileSync(join(EXPECTED_DIR, file), 'utf8'));
      const actual = normalizeJSON(convert(doc, 'd2c-figma', { expandD2cSliceChildren: false }));
      const diffs = deepDiff(expected, actual);
      expect(diffs, `${name} 差异: ${diffs.slice(0, 10).join('; ')}`).toEqual([]);
    }
  });
});
