/**
 * Dev 预览生成脚本：mock 设计源 → 归一化 → 层树 → 虚拟 DOM → HTML。
 *
 * 输出到脚本旁 `.cache/preview.html`，浏览器直接打开目检布局。
 * 运行：bun run src/lanhu/engine/preview.script.ts
 */

import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import figmaJson from '../../../mocks/figma_json.json';
import { convertDesignSource } from '../design-convert';
import { buildLayerTree } from '../design-tree';
import { renderDevPreview } from './preview';
import { buildVirtualDOM } from './vdom';

const scriptDir = fileURLToPath(new URL('.', import.meta.url));

const tree = buildLayerTree(convertDesignSource(figmaJson, 'd2c-figma'));
const html = renderDevPreview(buildVirtualDOM(tree));

const outPath = join(scriptDir, '.cache', 'preview.html');
mkdirSync(join(scriptDir, '.cache'), { recursive: true });
writeFileSync(outPath, html);
console.log(`已生成 ${outPath}（${html.length} 字节）`);
execSync(`bun x biome format ${outPath} --fix --vcs-use-ignore-file=false`);
