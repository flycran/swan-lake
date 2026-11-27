// 生成差分基线黑盒：定位 d2c 转换器 → 递归补齐依赖闭包 → 组装 .reverse/golden/
// 用法：bun run scripts/reverse/build-golden.ts [--force]
//   --force 重新发现/下载 chunk 并重新拆包（蓝湖发版后用）
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { cac } from 'cac';
import {
  collectClosure,
  ensureBundles,
  ensureWebcrack,
  GOLDEN_DIR,
  loadGoldenConverter,
  locateConverterModule,
} from './lib';

const cli = cac('reverse:build-golden');
cli.option('--force', '重新发现/下载 chunk 并重新拆包（蓝湖发版后用）').help();
const { help, force: forceFlag } = cli.parse().options;
if (help) process.exit(0);
const force = forceFlag === true;
const chunks = await ensureBundles(force);
await ensureWebcrack(force);

const converterPath = locateConverterModule();
console.log(`[locate] 转换器模块: ${converterPath}`);

mkdirSync(GOLDEN_DIR, { recursive: true });
const modules = collectClosure(converterPath, GOLDEN_DIR);

// 来源清单：记录提取时的 chunk 版本与依赖闭包，供发版后对比
const manifest = {
  generatedAt: new Date().toISOString(),
  designDetailChunk: chunks['design-detail'],
  chunks,
  converterModule: `${basename(converterPath).replace(/\.js$/, '')}.cjs`,
  entry: modules[0],
  modules,
};
writeFileSync(join(GOLDEN_DIR, 'MANIFEST.json'), `${JSON.stringify(manifest, null, 2)}\n`);

// 冒烟：黑盒必须可加载且导出转换入口 c（与蓝湖调用 Pt.c 对应）
loadGoldenConverter();
console.log(`[golden] 就绪: ${modules.join(', ')}`);
console.log(
  '[golden] 入口: loadGoldenConverter()，等价于蓝湖 c(doc, "d2c-figma", { expandD2cSliceChildren: false })',
);
