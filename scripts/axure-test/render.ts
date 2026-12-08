/**
 * 临时验证脚本：下载页面资源（按 md5 落盘）→ 启动浏览器 → 路由本地文件 → 打开页面。
 *
 *   bun run scripts/axure-test/render.ts                      # 默认读 .cache/axure-test/page.mapping.json
 *   bun run scripts/axure-test/render.ts page.mapping.json     # 只写文件名，回退到 .cache/axure-test/
 *   bun run scripts/axure-test/render.ts --mapping-md5 <md5>   # 直接从 CDN 取 mapping
 *
 * 固定有头：这个脚本的用途就是看页面，浏览器保持打开直到你手动关闭。
 */
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  buildAssetIndex,
  downloadAxurePage,
  downloadPageAssets,
} from '../../src/lanhu/document/axure/download';
import { parseAxurePageMapping } from '../../src/lanhu/document/axure/model';
import { renderDocumentPage } from '../../src/lanhu/document/browser/render';

function parseArgs(argv: string[]) {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg.startsWith('--')) {
      const name = arg.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[name] = next;
        i++;
      } else {
        flags[name] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

/** 允许只写文件名：找不到时回退到 .cache/axure-test/ 下的同名文件 */
async function loadMapping(pathArg?: string) {
  const candidates = pathArg
    ? [pathArg, path.join('.cache/axure-test', path.basename(pathArg))]
    : ['.cache/axure-test/page.mapping.json'];
  for (const candidate of candidates) {
    try {
      return parseAxurePageMapping(JSON.parse(await readFile(candidate, 'utf8')));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  throw new Error(`找不到 mapping 文件：${candidates.join(' 或 ')}`);
}

const { positional, flags } = parseArgs(process.argv.slice(2));
const destDir = typeof flags.dest === 'string' ? flags.dest : '.cache/axure-test/store';
// 不传 --doc 时自动生成一个，省去手工输入；传了就用传入值，便于多次运行复用索引
const docId =
  typeof flags.doc === 'string' ? flags.doc : `axtest-${randomBytes(3).toString('hex')}`;
const screenshotPath = typeof flags.screenshot === 'string' ? flags.screenshot : undefined;
const mappingMd5 = typeof flags['mapping-md5'] === 'string' ? flags['mapping-md5'] : undefined;

const { mapping, stats } = mappingMd5
  ? await downloadAxurePage(mappingMd5, { destDir, onProgress: () => {} })
  : await (async () => {
      const mapping = await loadMapping(positional[0]);
      return {
        mapping,
        stats: await downloadPageAssets(mapping, { destDir, onProgress: () => {} }),
      };
    })();

console.log(
  `页面 ${mapping.url}：下载 ${stats.downloaded}，跳过 ${stats.skipped}，失败 ${stats.failed.length}`,
);
console.log(`文档 ${docId}`);
console.log(`存储 ${path.resolve(destDir)}`);

const result = await renderDocumentPage({
  docId,
  index: buildAssetIndex(mapping),
  storeDir: destDir,
  entry: mapping.url,
  headless: false,
  keepOpen: true,
  screenshot: Boolean(screenshotPath),
});

console.log(`渲染 ${result.url} → ${result.title || '(无标题)'}`);
console.log('浏览器已打开，关闭窗口后本命令才会退出。');
if (result.diagnostics.length > 0) {
  console.log('诊断:');
  for (const line of result.diagnostics.slice(0, 10)) console.log('  ' + line);
}
if (screenshotPath && result.screenshot) {
  await writeFile(screenshotPath, result.screenshot);
  console.log(`截图 ${path.resolve(screenshotPath)}`);
}
