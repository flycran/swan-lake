/**
 * 本地标注文本对比：在登录后的蓝湖标注页逐个点击图层，读取右侧面板的
 * 「位置 / 大小 / 代码」文本，与引擎虚拟 DOM 的输出逐行文本对比。
 *
 * 引擎侧只读虚拟 DOM 元素的公开面：位置由 layout 沿父链累加回画板全局坐标
 * （官方「位置」即画板全局坐标），代码取 getAttribute('style') 的声明文本。
 * 官方代码块只有元素级一份，富文本各段的样式不参与比较。
 *
 * 只做文本对比；两侧声明先经 Biome CSS formatter 归一化，纯格式差异
 * （函数内空白、十六进制大小写、逗号后空白等）不参与判定。
 * 官方数据只能从登录页读取，因此不接入 CI，按需本地执行。
 *
 * 用法：
 *   bun run compare:design --headed         # 首次：在打开的浏览器里登录
 *   bun run compare:design                  # 已有登录态：无头执行
 *   bun run compare:design --source <设计源> --kind <源类型> --official <official.json>   # 离线回放
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cac } from 'cac';
import { type BrowserContext, chromium, type Page } from 'playwright';
import { getDesignImageInfo } from '../../src/api';
import { fetchDesignSource } from '../../src/lanhu/api/fetch';
import {
  convertDesignSource,
  type DesignSourceKind,
  resolveSourceKind,
} from '../../src/lanhu/design/convert';
import { buildLayerTree } from '../../src/lanhu/design/tree';
import { buildVirtualDOM, type LanhuElement } from '../../src/lanhu/render/vdom';
import { createCssDeclarationFormatter } from './css-normalize';

const ROOT = new URL('../..', import.meta.url).pathname;
const DEFAULT_STATE = join(ROOT, '.playwright-mcp/design-compare-state.json');
const DEFAULT_PROFILE = join(ROOT, '.playwright-mcp/design-compare-profile');
const DEFAULT_OUT = join(ROOT, '.playwright-mcp/design-compare');

/** --kind 的合法取值 */
const DESIGN_SOURCE_KINDS: readonly DesignSourceKind[] = [
  'd2c-figma',
  'd2c-master',
  'd2c-ps',
  'd2c-ps-uxp',
  'd2c-xd',
];

interface Options {
  projectId?: string;
  imageId?: string;
  source?: string;
  kind?: DesignSourceKind;
  /** 已录制的 official.json；传入则跳过浏览器采集 */
  official?: string;
  statePath: string;
  outDir: string;
  headed: boolean;
}

function parseOptions(): Options {
  const cli = cac('compare:design');
  cli
    .option('--project <id>', '项目 id，默认 env CONTRACT_CHECK_PROJECT_ID')
    .option('--image <id>', '画板 id，默认 env CONTRACT_CHECK_IMAGE_ID')
    .option('--source <path>', '本地设计源 JSON，跳过接口拉取（须配合 --kind）')
    .option('--kind <kind>', '源类型：d2c-figma / d2c-master / d2c-ps / d2c-ps-uxp / d2c-xd')
    .option('--official <path>', '回放已录制的 official.json，跳过浏览器采集')
    .option('--state <path>', 'playwright 登录态存储路径')
    .option('--out <dir>', '对比结果输出目录')
    .option('--headed', '有头模式执行（可观察浏览器）')
    .help();
  const opts = cli.parse().options;
  if (opts.help) process.exit(0);

  const source = opts.source as string | undefined;
  const kind = opts.kind as DesignSourceKind | undefined;
  // 本地文件没有 json_url 可供分流，Figma 与 MasterGo 链路的转换结果并不相同
  if (source && !kind) throw new Error('使用 --source 时必须用 --kind 指定源类型');
  if (kind && !DESIGN_SOURCE_KINDS.includes(kind)) {
    throw new Error(`--kind 取值须为以下之一：${DESIGN_SOURCE_KINDS.join(' / ')}`);
  }
  return {
    projectId: (opts.project as string | undefined) ?? process.env.CONTRACT_CHECK_PROJECT_ID,
    imageId: (opts.image as string | undefined) ?? process.env.CONTRACT_CHECK_IMAGE_ID,
    source,
    kind,
    official: opts.official as string | undefined,
    statePath: (opts.state as string | undefined) ?? DEFAULT_STATE,
    outDir: (opts.out as string | undefined) ?? DEFAULT_OUT,
    headed: opts.headed === true,
  };
}

/** 联网拉取设计源、打开标注页都依赖项目与画板 id */
function requireTarget(options: Options): { projectId: string; imageId: string } {
  if (!options.projectId || !options.imageId) {
    throw new Error(
      '缺少 --project / --image（或 env CONTRACT_CHECK_PROJECT_ID / CONTRACT_CHECK_IMAGE_ID）；' +
        '完全离线需同时给出 --source、--kind 与 --official',
    );
  }
  return { projectId: options.projectId, imageId: options.imageId };
}

/** 读取设计源并确定源类型：在线按 json_url 分流（与蓝湖前端一致），本地须显式指定 */
async function loadDesignDocument(options: Options): Promise<{
  doc: unknown;
  kind: DesignSourceKind;
}> {
  if (options.source) {
    if (!options.kind) throw new Error('使用 --source 时必须用 --kind 指定源类型');
    return { doc: JSON.parse(readFileSync(options.source, 'utf8')), kind: options.kind };
  }
  const { projectId, imageId } = requireTarget(options);
  const response = await getDesignImageInfo({
    query: { project_id: projectId, image_id: imageId },
  });
  if (response.error) throw new Error(`拉取设计图信息失败：${String(response.error)}`);
  const version = response.data?.result?.versions?.[0];
  if (!version?.json_url) throw new Error('设计图信息缺少 versions[0].json_url');
  const kind = resolveSourceKind(version.json_url);
  if (!kind) throw new Error('该设计源为 Sketch 上传链路（文档本身即内部模型），不在对比范围内');
  const source = await fetchDesignSource(version.json_url);
  if (source.error) throw new Error(`拉取设计源 JSON 失败：${String(source.error)}`);
  // 该直链以 text/plain 返回，SDK 不会自动解析
  const doc = typeof source.data === 'string' ? JSON.parse(source.data) : source.data;
  console.log(`[compare] 源类型 ${kind}（按 json_url 分流）`);
  return { doc, kind };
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
const formatPx = (value: number): string => `${round2(value)}px`;

/** vdom 解算的相对偏移沿父链累加回画板全局坐标 */
function globalOffset(el: LanhuElement, root: LanhuElement): { left: number; top: number } {
  let left = 0;
  let top = 0;
  for (
    let cur: LanhuElement | null = el;
    cur && cur !== root;
    cur = cur.parentElement as LanhuElement | null
  ) {
    const layout = cur.layout;
    if (!layout) continue;
    if (layout.position === 'absolute') {
      left += layout.left;
      top += layout.top;
    }
  }
  return { left, top };
}

/** 声明之间的分隔：分号后紧跟 `属性名:`；值内的分号（如 data URI）不切 */
const DECLARATION_SEPARATOR = /;\s*(?=[a-z-]+\s*:)/;

/** 元素的声明文本行。官方代码块不含定位，position / transform 由「位置」对比覆盖 */
function engineCode(el: LanhuElement): string[] {
  return (el.getAttribute('style') ?? '')
    .split(DECLARATION_SEPARATOR)
    .map((declaration) => declaration.trim().replace(/;$/, '').trim())
    .filter((declaration) => declaration !== '' && !/^(position|transform):/.test(declaration))
    .map((declaration) => `${declaration};`);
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

/** 官方图层的 data-id 即图层序号，与虚拟 DOM 的先序一一对应 */
function compare(
  records: OfficialRecord[],
  root: LanhuElement,
  els: LanhuElement[],
  formatDeclaration: (declaration: string) => string,
): CompareRow[] {
  // 行序不属于语义：先归一化格式，再按行字符串排序后拼接比较
  const normalizeLines = (lines: string[]): string[] =>
    lines.map(formatDeclaration).filter(Boolean).sort();
  return records.map((record) => {
    const el = els[record.dataId - 1];
    const engineName = el?.info?.name ?? null;
    const offset = el ? globalOffset(el, root) : null;
    const enginePosition = offset ? `${formatPx(offset.left)} ${formatPx(offset.top)}` : '';
    const engineSize = el ? `${el.style.width} ${el.style.height}` : '';
    const officialPosition = record.position?.join(' ') ?? null;
    const officialSize = record.size?.join(' ') ?? null;
    const officialLines = normalizeLines(splitLines(record.code));
    const engineLines = normalizeLines(el ? engineCode(el) : []);
    // 官方面板读取时已 trim，引擎直接取源名；源里常有首尾空白，比较前统一裁掉
    const officialName = record.name?.trim() ?? null;
    const trimmedEngineName = engineName?.trim() ?? null;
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
        (!el
          ? '未找到对应引擎节点'
          : officialName !== null &&
              trimmedEngineName !== null &&
              officialName !== trimmedEngineName
            ? `图层名不一致：官方=${JSON.stringify(officialName)} 引擎=${JSON.stringify(trimmedEngineName)}`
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

/** 打开标注页逐图层采集官方文本；首次登录时保存登录态 */
async function collectFromBrowser(options: Options): Promise<OfficialRecord[]> {
  const { projectId, imageId } = requireTarget(options);
  const query = new URLSearchParams({
    pid: projectId,
    project_id: projectId,
    image_id: imageId,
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
    return records;
  } finally {
    await close();
  }
}

async function main(): Promise<void> {
  const options = parseOptions();
  mkdirSync(options.outDir, { recursive: true });

  const { doc, kind } = await loadDesignDocument(options);
  const root = buildVirtualDOM(buildLayerTree(convertDesignSource(doc as { meta: unknown }, kind)));
  const els = [
    root,
    ...(Array.from(root.querySelectorAll('view,text')) as unknown as LanhuElement[]),
  ].filter((el) => el.info !== null);
  console.log(`[compare] 引擎元素 ${els.length}`);

  const records = options.official
    ? (JSON.parse(readFileSync(options.official, 'utf8')) as OfficialRecord[])
    : await collectFromBrowser(options);
  console.log(
    `[compare] 官方图层 ${records.length}${options.official ? `（回放 ${options.official}）` : ''}`,
  );
  if (records.length !== els.length) {
    console.warn(`[compare] 引擎元素与官方图层数量不一致，多出的图层将报「未找到对应引擎节点」`);
  }

  const rows = compare(records, root, els, createCssDeclarationFormatter());
  const failed = rows.filter(rowFails);
  // 回放不重写录制源
  if (!options.official) {
    writeFileSync(join(options.outDir, 'official.json'), `${JSON.stringify(records, null, 2)}\n`);
  }
  writeFileSync(join(options.outDir, 'report.json'), `${JSON.stringify(rows, null, 2)}\n`);
  writeFileSync(join(options.outDir, 'report.md'), `${renderReport(rows, designName(options))}\n`);
  console.log(
    `[compare] ${rows.length} 个图层，${failed.length} 个存在差异；报告 ${options.outDir}/report.md`,
  );
  if (failed.length > 0) process.exitCode = 1;
}

function designName(options: Options): string {
  return options.source ?? options.imageId ?? options.official ?? 'official';
}

main().catch((error) => {
  console.error(`[compare] 失败：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
