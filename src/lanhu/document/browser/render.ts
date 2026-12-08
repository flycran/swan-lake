/**
 * 渲染层：启动浏览器 → 挂文档路由 → 打开页面 → 可选截图。
 */
import { docUrl, installDocRoutes } from '../axure/route';
import { type LaunchOptions, launchDocumentBrowser } from './launch';

export interface RenderPageOptions {
  docId: string;
  /** 该文档的 src → sign_md5 */
  index: Map<string, string>;
  /** md5 存储根目录 */
  storeDir: string;
  /** 页面在 mapping 里的原始路径，如 "发现-推荐.html" */
  entry: string;
  /** 开发时 false 可看到浏览器窗口；默认 true */
  headless?: boolean;
  viewport?: { width: number; height: number };
  timeoutMs?: number;
  /** 传 true 返回整页截图 */
  screenshot?: boolean;
  /** 渲染完不关浏览器，等用户手动关闭（开发看界面用） */
  keepOpen?: boolean;
  env?: NodeJS.ProcessEnv;
}

export interface RenderPageResult {
  url: string;
  title: string;
  /** 页面 JS 报错与失败请求，非致命 */
  diagnostics: string[];
  screenshot?: Buffer;
}

export async function renderDocumentPage(options: RenderPageOptions): Promise<RenderPageResult> {
  const browser = await launchDocumentBrowser({
    headless: options.headless,
    env: options.env,
  } satisfies LaunchOptions);
  const diagnostics: string[] = [];

  try {
    const context = await browser.newContext({
      viewport: options.viewport ?? { width: 1440, height: 900 },
      serviceWorkers: 'block',
    });
    await installDocRoutes(context, {
      docId: options.docId,
      index: options.index,
      storeDir: options.storeDir,
    });

    const page = await context.newPage();
    page.on('pageerror', (error) => diagnostics.push(`pageerror: ${String(error).slice(0, 200)}`));
    page.on('requestfailed', (request) => {
      const failure = request.failure();
      diagnostics.push(`requestfailed: ${request.url()} ${failure?.errorText ?? ''}`.trim());
    });

    const url = docUrl(options.docId, options.entry);
    await page.goto(url, { waitUntil: 'networkidle', timeout: options.timeoutMs ?? 60_000 });

    const title = await page.title();
    const screenshot = options.screenshot ? await page.screenshot({ fullPage: true }) : undefined;

    if (options.keepOpen) {
      // 交给用户关闭窗口；关掉后再返回
      await new Promise<void>((resolve) => browser.once('disconnected', () => resolve()));
      return { url, title, diagnostics, screenshot };
    }

    await context.close();
    return { url, title, diagnostics, screenshot };
  } finally {
    await browser.close().catch(() => {});
  }
}

export interface RenderPagesOptions {
  docId: string;
  storeDir: string;
  /** 页面与其资源索引，按展示顺序 */
  pages: { entry: string; index: Map<string, string> }[];
  viewport?: { width: number; height: number };
  timeoutMs?: number;
  screenshot?: boolean;
  env?: NodeJS.ProcessEnv;
}

export interface RenderedPage {
  entry: string;
  title: string;
  screenshots: Buffer[];
  diagnostics: string[];
}

/** 批量渲染：共用一个浏览器，逐页开新 context */
export async function renderDocumentPages(options: RenderPagesOptions): Promise<RenderedPage[]> {
  const browser = await launchDocumentBrowser({ env: options.env });
  const results: RenderedPage[] = [];

  try {
    for (const item of options.pages) {
      const diagnostics: string[] = [];
      const context = await browser.newContext({
        viewport: options.viewport ?? { width: 1440, height: 900 },
        serviceWorkers: 'block',
      });
      try {
        await installDocRoutes(context, {
          docId: options.docId,
          index: item.index,
          storeDir: options.storeDir,
        });
        const page = await context.newPage();
        page.on('pageerror', (error) =>
          diagnostics.push(`pageerror: ${String(error).slice(0, 200)}`),
        );
        await page.goto(docUrl(options.docId, item.entry), {
          waitUntil: 'networkidle',
          timeout: options.timeoutMs ?? 60_000,
        });
        const title = await page.title();
        const screenshots = options.screenshot
          ? [await page.screenshot({ fullPage: true, animations: 'disabled' })]
          : [];
        results.push({ entry: item.entry, title, screenshots, diagnostics });
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }

  return results;
}
