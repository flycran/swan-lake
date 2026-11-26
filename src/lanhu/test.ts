import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import figmaJson from '../../mocks/figma_json.json';
import { convertDesignSource } from './design-convert';
import { buildLayerTree } from './design-tree';

const scriptDir = fileURLToPath(new URL('.', import.meta.url));
const tree = buildLayerTree(convertDesignSource(figmaJson, 'd2c-figma'));
const outPath = join(scriptDir, '.cache', 'preview.json');
mkdirSync(join(scriptDir, '.cache'), { recursive: true });
writeFileSync(outPath, JSON.stringify(tree));
console.log(`已生成 ${outPath}`);
execSync(`bun x biome format ${outPath} --fix --vcs-use-ignore-file=false`);
