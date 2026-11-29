// 在裁判容器内按视口截图；页面出现滚动条本身是还原问题，不截整页
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';

// 从全局安装目录解析 playwright，脚本运行位置不在 node_modules 下
const require = createRequire('/usr/local/lib/node_modules/playwright/package.json');
const { chromium } = require('playwright') as typeof import('playwright');

function readArg(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (value === undefined) throw new Error(`缺少参数 ${name}`);
  return value;
}

const url = readArg('--url');
const width = Number(readArg('--width'));
const height = Number(readArg('--height'));
const out = readArg('--out');

await mkdir(dirname(out), { recursive: true });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
try {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'networkidle', timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: out, fullPage: false });
} finally {
  await browser.close();
}
