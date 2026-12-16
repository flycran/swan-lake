/**
 * 本地对比：指定画板，打开蓝湖标注页读取官方结果，再与本项目虚拟 DOM 输出比较。
 *
 * 只支持在线画板；不做本地设计源、录制回放或浏览器来源兼容。
 * 两侧声明先经 CSS formatter 归一化并按声明排序，纯格式与行序差异不参与判定。
 *
 * 目标默认来自 CONTRACT_CHECK_PROJECT_ID / CONTRACT_CHECK_IMAGE_ID；
 * 两个位置参数可临时覆盖环境变量。默认无头，首次无 profile 时自动有头登录。
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { cac } from 'cac';
import { type BrowserContext, chromium, type Page } from 'playwright';
import { loadDesignTree } from '../../src/lanhu/design/load';
import { convertNodeStyle } from '../../src/lanhu/render/style';
import { buildVirtualDOM, type LanhuElement } from '../../src/lanhu/render/vdom';
import { createCssDeclarationFormatter } from './css-normalize';

const ROOT = new URL('../..', import.meta.url).pathname;
const PROFILE = join(ROOT, '.playwright-mcp/design-compare-profile');
const USAGE = 'bun run compare:design [<projectId> <imageId>] [--headed]';

interface OfficialRecord {
  dataId: number;
  name: string | null;
  position: string | null;
  size: string | null;
  code: string | null;
  error?: string;
}

interface EngineRecord {
  name: string | null;
  position: string;
  size: string;
  code: string;
}

interface CompareRow {
  dataId: number;
  officialName: string | null;
  engineName: string | null;
  officialPosition: string | null;
  enginePosition: string;
  officialSize: string | null;
  engineSize: string;
  officialCode: string;
  engineCode: string;
  error?: string;
}

const round2 = (value: number): string => String(Math.round(value * 100) / 100);
const formatPx = (value: number): string => `${round2(value)}px`;

async function readPanel(page: Page): Promise<Omit<OfficialRecord, 'dataId'>> {
  return page.evaluate(() => {
    const drawer = document.querySelector('.info-drawer');
    if (!drawer) return { name: null, position: null, size: null, code: null };
    const items = Array.from(drawer.querySelectorAll('.annotation_item ul > li'));
    const read = (titles: string[]): string | null => {
      const li = items.find((item) => {
        const title = item.querySelector('.item_title')?.textContent?.trim();
        return title !== undefined && titles.includes(title);
      });
      const values = Array.from(li?.querySelectorAll('.item_two .two') ?? []).map((el) =>
        (el.textContent ?? '').trim(),
      );
      return values.length >= 2 ? values.slice(0, 2).join(' ') : null;
    };
    const nameItem = items.find((item) => {
      const title = item.querySelector('.item_title')?.textContent?.trim();
      return title !== undefined && ['图层', 'Layer'].includes(title);
    });
    const boxes = Array.from(drawer.querySelectorAll('.code_box.break-line'));
    return {
      name: nameItem?.querySelector('.layer_name')?.textContent?.trim() ?? null,
      position: read(['位置', 'Position']),
      size: read(['大小', 'Size']),
      code: boxes.map((el) => (el as HTMLElement).innerText).join('\n') || null,
    };
  });
}

/** 逐图层点击：临时关闭其他图层的 pointer-events，让鼠标命中目标叠层 */
async function clickLayer(page: Page, dataId: number): Promise<boolean> {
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
  if (!point) return false;
  await page.mouse.click(point.x, point.y);
  return true;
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

async function collectOfficial(
  projectId: string,
  imageId: string,
  headed: boolean,
): Promise<OfficialRecord[]> {
  const query = new URLSearchParams({
    pid: projectId,
    project_id: projectId,
    image_id: imageId,
    fromEditor: 'true',
    type: 'image',
  });
  const url = `https://lanhuapp.com/web/#/item/project/detailDetach?${query.toString()}`;

  // 高频运行默认无头；没有 profile 时自动用有头模式完成首次登录
  if (headed && !existsSync(PROFILE)) {
    console.log('[compare] 未发现登录态，请在打开的浏览器里登录蓝湖');
  }
  const context: BrowserContext = await chromium.launchPersistentContext(PROFILE, {
    headless: !headed,
    args: ['--no-sandbox'],
    viewport: { width: 1920, height: 1080 },
    locale: 'zh-CN',
  });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForSelector('.layers_item', { timeout: 180_000 });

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
        if (!(await clickLayer(page, dataId))) {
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
        // 标注抽屉刚打开时代码块可能还没渲染；等它出现再读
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
        records.push({ dataId, ...(await readPanel(page)) });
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
    return records;
  } finally {
    await context.close();
  }
}

const emptyEngineRecord = (): EngineRecord => ({
  name: null,
  position: '',
  size: '',
  code: '',
});

function engineRecord(el: LanhuElement, origin: { left: number; top: number }): EngineRecord {
  const style = convertNodeStyle(el.info, { layout: el.layout }).style;
  const rect = el.getBoundingClientRect();
  return {
    name: el.info.name ?? null,
    position: `${formatPx(rect.left - origin.left)} ${formatPx(rect.top - origin.top)}`,
    size: `${style.width ?? ''} ${style.height ?? ''}`,
    // 官方代码块不含定位；position / transform 由「位置」对比覆盖
    code: Object.entries(style)
      .filter(([key]) => key !== 'position' && key !== 'transform')
      .map(([key, value]) => `${key}: ${value};`)
      .join('\n'),
  };
}

function compare(
  records: OfficialRecord[],
  els: LanhuElement[],
  formatDeclaration: (declaration: string) => string,
): CompareRow[] {
  const origin = els[0]?.getBoundingClientRect() ?? { left: 0, top: 0 };
  const normalizeLines = (code: string | null): string[] =>
    (code ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map(formatDeclaration)
      .filter(Boolean)
      .sort();
  return Array.from({ length: Math.max(records.length, els.length) }, (_, index) => {
    const record = records[index];
    const el = els[index];
    const engine = el ? engineRecord(el, origin) : emptyEngineRecord();
    const officialName = record?.name ?? null;
    const engineName = engine.name?.trim() ?? null;
    return {
      dataId: record?.dataId ?? index + 1,
      officialName,
      engineName,
      officialPosition: record?.position ?? null,
      enginePosition: engine.position,
      officialSize: record?.size ?? null,
      engineSize: engine.size,
      officialCode: normalizeLines(record?.code ?? null).join('\n'),
      engineCode: normalizeLines(engine.code).join('\n'),
      error:
        record?.error ??
        (!record ? '缺少官方记录' : undefined) ??
        (!el ? '缺少引擎节点' : undefined) ??
        (officialName !== null && engineName !== null && officialName !== engineName
          ? `图层名不一致：官方=${JSON.stringify(officialName)} 引擎=${JSON.stringify(engineName)}`
          : undefined),
    };
  });
}

const rowFails = (row: CompareRow): boolean =>
  row.error !== undefined ||
  row.officialPosition !== row.enginePosition ||
  row.officialSize !== row.engineSize ||
  row.officialCode !== row.engineCode;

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
      `- 位置：官方 \`${row.officialPosition ?? '未读取'}\` / 引擎 \`${row.enginePosition}\``,
    );
    lines.push(`- 大小：官方 \`${row.officialSize ?? '未读取'}\` / 引擎 \`${row.engineSize}\``);
    if (row.officialCode !== row.engineCode) {
      lines.push('- 代码（官方）：');
      lines.push('  ```css');
      lines.push(...(row.officialCode ?? '').split('\n').map((line) => `  ${line}`));
      lines.push('  ```');
      lines.push('- 代码（引擎）：');
      lines.push('  ```css');
      lines.push(...row.engineCode.split('\n').map((line) => `  ${line}`));
      lines.push('  ```');
    }
    lines.push('');
  }
  return lines.join('\n');
}

function parseTarget(): { projectId: string; imageId: string; headed: boolean } {
  const cli = cac('compare:design');
  cli
    .usage('[<projectId> <imageId>] [--headed]')
    .option('--headed', '有头模式运行，用于首次或重新登录')
    .help();
  // cac 输出 help 后不会自动退出，直接执行的脚本需自行终止
  const { args, options } = cli.parse();
  if (options.help) process.exit(0);

  const [projectIdArg, imageIdArg] = args;
  if (args.length > 2) throw new Error(`用法：${USAGE}`);
  const projectId = projectIdArg ?? process.env.CONTRACT_CHECK_PROJECT_ID;
  const imageId = imageIdArg ?? process.env.CONTRACT_CHECK_IMAGE_ID;
  if (!projectId || !imageId) {
    throw new Error(
      `缺少画板目标：优先设置 CONTRACT_CHECK_PROJECT_ID / CONTRACT_CHECK_IMAGE_ID，` +
        `或使用 ${USAGE}`,
    );
  }
  return { projectId, imageId, headed: options.headed === true };
}

async function main(): Promise<void> {
  const { projectId, imageId, headed } = parseTarget();

  const loaded = await loadDesignTree(projectId, imageId);
  const root = buildVirtualDOM(loaded.tree).artboardElement;
  const els = [root, ...(Array.from(root.querySelectorAll('view')) as LanhuElement[])].filter(
    (el) => el.info !== null,
  );
  console.log(`[compare] 引擎图层 ${els.length}`);

  const records = await collectOfficial(projectId, imageId, headed);
  console.log(`[compare] 官方图层 ${records.length}`);

  const rows = compare(records, els, createCssDeclarationFormatter());
  console.log(renderReport(rows, loaded.info.name ?? imageId));
  if (rows.some(rowFails)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`[compare] 失败：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
