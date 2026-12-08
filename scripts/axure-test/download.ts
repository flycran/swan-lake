/**
 * 临时验证脚本：传入单页 mapping 或 mapping_md5，把该页全部资源下载到本地。
 *
 *   bun run scripts/axure-test/download.ts <mapping.json> [--dest <dir>] [--force] [--concurrency 6]
 *   bun run scripts/axure-test/download.ts --mapping-md5 <md5> [--dest <dir>]
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { downloadAxurePage, downloadPageAssets } from '../../src/lanhu/document/axure/download';
import { parseAxurePageMapping } from '../../src/lanhu/document/axure/model';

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

const { positional, flags } = parseArgs(process.argv.slice(2));
const destDir = typeof flags.dest === 'string' ? flags.dest : '.cache/axure-test';
const concurrency = typeof flags.concurrency === 'string' ? Number(flags.concurrency) : 6;
const force = flags.force === true;

const onProgress = (event: { type: string; src: string; bytes?: number; error?: string }) => {
  if (event.type === 'fail') {
    console.log(`✗ ${event.src}  ${event.error}`);
    return;
  }
  const size = `${((event.bytes ?? 0) / 1024).toFixed(1)} KB`.padStart(9);
  console.log(`${event.type === 'skip' ? '·' : '✓'} ${size}  ${event.src}`);
};

const mappingMd5 = typeof flags['mapping-md5'] === 'string' ? flags['mapping-md5'] : undefined;

const { mapping, stats } = mappingMd5
  ? await downloadAxurePage(mappingMd5, { destDir, concurrency, force, onProgress })
  : await (async () => {
      const mappingPath = positional[0] ?? '.cache/axure-test/page.mapping.json';
      const mapping = parseAxurePageMapping(JSON.parse(await readFile(mappingPath, 'utf8')));
      return {
        mapping,
        stats: await downloadPageAssets(mapping, { destDir, concurrency, force, onProgress }),
      };
    })();

console.log('');
console.log(`页面: ${mapping.url}`);
console.log(`输出: ${path.resolve(destDir)}`);
console.log(
  `共 ${stats.total} 个资源：下载 ${stats.downloaded}，跳过 ${stats.skipped}，失败 ${stats.failed.length}`,
);
console.log(`体积 ${(stats.bytes / 1024 / 1024).toFixed(2)} MB，耗时 ${stats.elapsedMs} ms`);
if (stats.failed.length > 0) process.exitCode = 1;
