// 对比工具：把一张产物截图与参考图目录中的全部画板做 SSIM 比较
import { readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { compareImages } from '../src/metrics/pixel';
import type { PixelMetrics } from '../src/types';

interface Match {
  pageId: string;
  path: string;
  pixel: PixelMetrics;
}

function readArg(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (value === undefined) throw new Error(`缺少参数 ${name}`);
  return value;
}

const screenshot = readArg('--screenshot');
const refsDir = readArg('--refs');
const width = Number(readArg('--width'));
const height = Number(readArg('--height'));

const files = (await readdir(refsDir)).filter((file) => file.endsWith('.png')).sort();
if (files.length === 0) {
  console.error(`参考图目录为空：${refsDir}`);
  process.exit(1);
}

const matches: Match[] = [];
for (const file of files) {
  const pageId = basename(file, '.png');
  const pixel = await compareImages(join(refsDir, file), screenshot, width, height);
  matches.push({ pageId, path: join(refsDir, file), pixel });
}

matches.sort((a, b) => b.pixel.ssim - a.pixel.ssim);
console.log(JSON.stringify({ best: matches[0] ?? null, matches }, null, 2));
