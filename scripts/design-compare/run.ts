/**
 * 本地标注文本对比：在登录后的蓝湖标注页逐个点击图层，读取右侧面板的
 * 「位置 / 大小 / 代码」文本，与引擎输出逐行文本对比。
 *
 * 只做文本对比，不解析 CSS、不归一化颜色：格式差异一律视为引擎待对齐项。
 * 官方数据只能从登录页读取，因此不接入 CI，按需本地执行。
 *
 * 用法：
 *   bun run compare:design --headed         # 首次：在打开的浏览器里登录
 *   bun run compare:design                  # 已有登录态：无头执行
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type BrowserContext, chromium, type Page } from 'playwright';
import { getDesignImageInfo } from '../../src/api';
import { convertDesignSource, type DesignSourceKind } from '../../src/lanhu/design-convert';
import { fetchDesignSource } from '../../src/lanhu/design-fetch';
import {
  buildLayerTree,
  flattenLayerTree,
  type SketchLayerNode,
} from '../../src/lanhu/design-tree';
import { convertNodeStyle } from '../../src/lanhu/sketch-style';

const ROOT = new URL('../..', import.meta.url).pathname;
const DEFAULT_STATE = join(ROOT, '.playwright-mcp/design-compare-state.json');
const DEFAULT_PROFILE = join(ROOT, '.playwright-mcp/design-compare-profile');
const DEFAULT_OUT = join(ROOT, '.playwright-mcp/design-compare');

interface Options {
  projectId: string;
  imageId: string;
  statePath: string;
  outDir: string;
  headed: boolean;
  source?: string;
}

function parseArgs(argv: string[]): Options {
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg || !arg.startsWith('--')) continue;
    const [key = '', inline] = arg.slice(2).split('=');
    if (inline !== undefined) {
      flags.set(key, inline);
      continue;
    }
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      flags.set(key, next);
      i += 1;
    } else {
      flags.set(key, true);
    }
  }
  const value = (key: string, fallback?: string): string => {
    const got = (flags.get(key) as string | undefined) ?? fallback;
    if (!got) throw new Error(`缺少 --${key}`);
    return got;
  };
  return {
    projectId: value('project', process.env.CONTRACT_CHECK_PROJECT_ID),
    imageId: value('image', process.env.CONTRACT_CHECK_IMAGE_ID),
    statePath: (flags.get('state') as string | undefined) ?? DEFAULT_STATE,
    outDir: (flags.get('out') as string | undefined) ?? DEFAULT_OUT,
    headed: flags.get('headed') === true,
    source: flags.get('source') as string | undefined,
  };
}

async function loadDesignDocument(options: Options): Promise<unknown> {
  if (options.source) return JSON.parse(readFileSync(options.source, 'utf8'));
  const response = await getDesignImageInfo({
    query: { project_id: options.projectId, image_id: options.imageId },
  });
  if (response.error) throw new Error(`拉取设计图信息失败：${String(response.error)}`);
  const version = response.data?.result?.versions?.[0];
  if (!version?.json_url) throw new Error('设计图信息缺少 versions[0].json_url');
  const source = await fetchDesignSource(version.json_url);
  if (source.error) throw new Error(`拉取设计源 JSON 失败：${String(source.error)}`);
  // 该直链以 text/plain 返回，SDK 不会自动解析
  return typeof source.data === 'string' ? JSON.parse(source.data) : source.data;
}

function resolveKind(host: string | undefined): DesignSourceKind | undefined {
  switch (host) {
    case 'figma':
      return 'd2c-figma';
    case 'mastergo':
      return 'd2c-master';
    case 'ps':
      return 'd2c-ps';
    case 'xd':
      return 'd2c-xd';
    default:
      return undefined;
  }
}

interface OfficialRecord {
  dataId: number;
  name: string | null;
  position: [string, string] | null;
  size: [string, string] | null;
  code: string | null;
  error?: string;
}

async function readPanel(page: Page): Promise<Omit<OfficialRecord, 'dataId'>> {
  return page.evaluate(() => {
    const drawer = document.querySelector('.info-drawer');
    if (!drawer) return { name: null, position: null, size: null, code: null };
    const items = Array.from(drawer.querySelectorAll('.annotation_item ul > li'));
    const read = (titles: string[]): [string, string] | null => {
      const li = items.find((item) => {
        const title = item.querySelector('.item_title')?.textContent?.trim();
        return title !== undefined && titles.includes(title);
      });
      if (!li) return null;
      const values = Array.from(li.querySelectorAll('.item_two .two')).map((el) =>
        (el.textContent ?? '').trim(),
      );
      return values.length >= 2 ? [values[0] ?? '', values[1] ?? ''] : null;
    };
    const nameItem = items.find((item) => {
      const title = item.querySelector('.item_title')?.textContent?.trim();
      return title !== undefined && ['图层', 'Layer'].includes(title);
    });
    const boxes = Array.from(drawer.querySelectorAll('.code_box.break-line'));
    const code =
      boxes.length > 0 ? boxes.map((el) => (el as HTMLElement).innerText).join('\n') : null;
    return {
      name: nameItem?.querySelector('.layer_name')?.textContent?.trim() ?? null,
      position: read(['位置', 'Position']),
      size: read(['大小', 'Size']),
      code,
    };
  });
}

/** 逐图层点击：临时关闭其他图层的 pointer-events，让鼠标命中目标叠层 */
async function clickLayer(page: Page, dataId: number): Promise<{ x: number; y: number } | null> {
  const point = await page.evaluate((id) => {
    for (const el of document.querySelectorAll('.layers_item')) {
      (el as HTMLElement).style.pointerEvents =
        el.getAttribute('data-id') === String(id) ? 'auto' : 'none';
    }
    const target = document.querySelector(`.layers_item[data-id="${id}"]`);
    if (!target) return null;
    const rect = target.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, dataId);
  if (!point) return null;
  await page.mouse.click(point.x, point.y);
  return point;
}

async function releaseLayers(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('.layers_item')) {
      (el as HTMLElement).style.pointerEvents = '';
    }
  });
}

/** 等两帧：Vue 的 DOM 更新与一次绘制完成，替代固定 sleep */
async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

async function collectOfficial(page: Page, timeoutMs: number): Promise<OfficialRecord[]> {
  await page.waitForSelector('.layers_item', { timeout: timeoutMs });
  const ids = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.layers_item'))
      .map((el) => Number(el.getAttribute('data-id')))
      .filter((id) => Number.isFinite(id))
      .sort((a, b) => a - b),
  );
  if (ids.length === 0) throw new Error('页面上没有找到图层命中框（.layers_item）');

  // 预热：先点一次把标注抽屉挂载出来，避免第一个图层读到空面板
  const first = ids[0];
  if (first !== undefined) {
    await clickLayer(page, first);
    await page.waitForTimeout(800);
  }

  const records: OfficialRecord[] = [];
  for (const dataId of ids) {
    try {
      const point = await clickLayer(page, dataId);
      if (!point) {
        records.push({
          dataId,
          name: null,
          position: null,
          size: null,
          code: null,
          error: '未找到命中框',
        });
        continue;
      }
      await nextFrames(page);
      // 首次点击时标注抽屉刚打开，代码块可能还没渲染；等它出现再读
      await page
        .waitForFunction(
          () => {
            const box = document.querySelector('.info-drawer .code_box.break-line');
            return !!box && (box as HTMLElement).innerText.trim().length > 0;
          },
          null,
          { timeout: 2000 },
        )
        .catch(() => {});
      const panel = await readPanel(page);
      records.push({ dataId, ...panel });
    } catch (error) {
      records.push({
        dataId,
        name: null,
        position: null,
        size: null,
        code: null,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  await releaseLayers(page);
  return records;
}

const round2 = (value: number): string => String(Math.round(value * 100) / 100);
const formatPx = (value: number | undefined): string => `${round2(value ?? 0)}px`;

function engineCode(node: SketchLayerNode): string[] {
  const { style, textRuns } = convertNodeStyle(node);
  return [style, ...textRuns].flatMap((block) =>
    Object.entries(block).map(([key, value]) => `${key}: ${value};`),
  );
}

function splitLines(text: string | null): string[] {
  return (text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

interface CompareRow {
  dataId: number;
  officialName: string | null;
  engineName: string | null;
  position: { official: string | null; engine: string };
  size: { official: string | null; engine: string };
  code: { equal: boolean; official: string[]; engine: string[] };
  error?: string;
}

function compare(records: OfficialRecord[], nodes: SketchLayerNode[]): CompareRow[] {
  return records.map((record) => {
    const node = nodes[record.dataId - 1];
    const engineName = node?.name ?? null;
    const enginePosition = node ? `${formatPx(node.left)} ${formatPx(node.top)}` : '';
    const engineSize = node ? `${formatPx(node.width)} ${formatPx(node.height)}` : '';
    const officialPosition = record.position?.join(' ') ?? null;
    const officialSize = record.size?.join(' ') ?? null;
    // 行序不属于语义：两边都按行字符串排序后再拼接比较
    const officialLines = splitLines(record.code).sort();
    const engineLines = (node ? engineCode(node) : []).sort();
    return {
      dataId: record.dataId,
      officialName: record.name,
      engineName,
      position: { official: officialPosition, engine: enginePosition },
      size: { official: officialSize, engine: engineSize },
      code: {
        equal: officialLines.join('\n') === engineLines.join('\n'),
        official: officialLines,
        engine: engineLines,
      },
      error:
        record.error ??
        (!node
          ? '未找到对应引擎节点'
          : record.name !== null && engineName !== null && record.name !== engineName
            ? `图层名不一致：官方=${record.name} 引擎=${engineName}`
            : undefined),
    };
  });
}

function rowFails(row: CompareRow): boolean {
  return (
    row.error !== undefined ||
    row.position.official !== row.position.engine ||
    row.size.official !== row.size.engine ||
    !row.code.equal
  );
}

function renderReport(rows: CompareRow[], designName: string): string {
  const failed = rows.filter(rowFails);
  const lines = [
    '# 标注文本对比',
    '',
    `- 设计图：${designName}`,
    `- 图层：${rows.length}`,
    `- 一致：${rows.length - failed.length}，差异：${failed.length}`,
    '',
  ];
  for (const row of failed) {
    lines.push(`## #${row.dataId} ${row.officialName ?? row.engineName ?? '(未命名)'}`);
    if (row.error) lines.push(`- ⚠️ ${row.error}`);
    lines.push(
      `- 位置：官方 \`${row.position.official ?? '未读取'}\` / 引擎 \`${row.position.engine}\``,
    );
    lines.push(`- 大小：官方 \`${row.size.official ?? '未读取'}\` / 引擎 \`${row.size.engine}\``);
    if (!row.code.equal) {
      lines.push('- 代码（官方）：');
      lines.push('  ```css');
      lines.push(...row.code.official.map((line) => `  ${line}`));
      lines.push('  ```');
      lines.push('- 代码（引擎）：');
      lines.push('  ```css');
      lines.push(...row.code.engine.map((line) => `  ${line}`));
      lines.push('  ```');
    }
    lines.push('');
  }
  return lines.join('\n');
}

async function openBrowser(options: Options): Promise<{
  context: BrowserContext;
  page: Page;
  close: () => Promise<void>;
}> {
  // 未指定时交给 Playwright 使用自带浏览器；显式指定才覆盖
  const executablePath = process.env.CHROME_PATH;
  if (existsSync(options.statePath)) {
    const browser = await chromium.launch({
      headless: !options.headed,
      executablePath,
      args: ['--no-sandbox'],
    });
    const context = await browser.newContext({
      storageState: options.statePath,
      viewport: { width: 1920, height: 1080 },
      locale: 'zh-CN',
    });
    const page = await context.newPage();
    return { context, page, close: () => browser.close() };
  }
  if (!options.headed) {
    throw new Error(`缺少登录态 ${options.statePath}。首次请加 --headed，在打开的浏览器里登录。`);
  }
  const context = await chromium.launchPersistentContext(DEFAULT_PROFILE, {
    headless: false,
    executablePath,
    args: ['--no-sandbox'],
    viewport: { width: 1920, height: 1080 },
    locale: 'zh-CN',
  });
  const page = context.pages()[0] ?? (await context.newPage());
  return { context, page, close: () => context.close() };
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  mkdirSync(options.outDir, { recursive: true });

  const doc = await loadDesignDocument(options);
  const host = (doc as { meta?: { host?: { name?: string } } }).meta?.host?.name;
  const nodes = flattenLayerTree(
    buildLayerTree(convertDesignSource(doc as { meta: unknown }, resolveKind(host))),
  );
  const designName = options.source ?? options.imageId;
  console.log(`[compare] 引擎节点 ${nodes.length}`);

  const query = new URLSearchParams({
    pid: options.projectId,
    project_id: options.projectId,
    image_id: options.imageId,
    fromEditor: 'true',
    type: 'image',
  });
  const url = `https://lanhuapp.com/web/#/item/project/detailDetach?${query.toString()}`;

  const { context, page, close } = await openBrowser(options);
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    if (!existsSync(options.statePath)) {
      console.log('[compare] 请在打开的浏览器里登录蓝湖并停在标注页；脚本会自动继续…');
    }
    const records = await collectOfficial(page, 180_000);
    console.log(`[compare] 已点击 ${records.length} 个图层`);

    if (!existsSync(options.statePath)) {
      await context.storageState({ path: options.statePath });
      console.log(`[compare] 登录态已保存：${options.statePath}`);
    }

    const rows = compare(records, nodes);
    const failed = rows.filter(rowFails);
    writeFileSync(join(options.outDir, 'official.json'), `${JSON.stringify(records, null, 2)}\n`);
    writeFileSync(join(options.outDir, 'report.json'), `${JSON.stringify(rows, null, 2)}\n`);
    writeFileSync(join(options.outDir, 'report.md'), `${renderReport(rows, designName)}\n`);
    console.log(
      `[compare] ${rows.length} 个图层，${failed.length} 个存在差异；报告 ${options.outDir}/report.md`,
    );
    if (failed.length > 0) process.exitCode = 1;
  } finally {
    await close();
  }
}

main().catch((error) => {
  console.error(`[compare] 失败：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
