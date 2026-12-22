import { beforeEach, describe, expect, it, vi } from 'vitest';
import { launchBrowser } from '../../../utils/browser';
import { docUrl, installDocRoutes } from '../axure/route';
import { renderDocumentPage, renderDocumentPages } from './render';

vi.mock('../../../utils/browser', () => ({ launchBrowser: vi.fn() }));
vi.mock('../axure/route', () => ({
  docUrl: vi.fn(),
  installDocRoutes: vi.fn(),
}));

const mockedLaunch = vi.mocked(launchBrowser);
const mockedDocUrl = vi.mocked(docUrl);
const mockedInstallRoutes = vi.mocked(installDocRoutes);

function fakePage(title = '页面标题') {
  const page = {
    on: vi.fn(),
    goto: vi.fn().mockResolvedValue(undefined),
    title: vi.fn().mockResolvedValue(title),
    screenshot: vi.fn().mockResolvedValue(Buffer.from('png')),
  };
  return page;
}

function fakeContext(page: ReturnType<typeof fakePage>) {
  return {
    newPage: vi.fn().mockResolvedValue(page),
    close: vi.fn().mockResolvedValue(undefined),
  };
}

function fakeBrowser(contexts: ReturnType<typeof fakeContext>[]) {
  const browser = {
    newContext: vi.fn(),
    once: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };
  for (const context of contexts) browser.newContext.mockResolvedValueOnce(context);
  return browser;
}

const baseOptions = {
  docId: 'doc-1',
  index: new Map([['index.html', 'md5']]),
  storeDir: '/tmp/store',
  entry: 'home.html',
};

beforeEach(() => {
  vi.clearAllMocks();
  mockedDocUrl.mockReturnValue('https://doc.test/home.html');
  mockedInstallRoutes.mockResolvedValue(undefined);
});

describe('renderDocumentPage', () => {
  it('完成页面导航并关闭 context 和 browser', async () => {
    const page = fakePage();
    const context = fakeContext(page);
    const browser = fakeBrowser([context]);
    mockedLaunch.mockResolvedValue(browser as never);

    const result = await renderDocumentPage(baseOptions);

    expect(mockedLaunch).toHaveBeenCalledWith({ headless: undefined, env: undefined });
    expect(mockedInstallRoutes).toHaveBeenCalledWith(context, {
      docId: baseOptions.docId,
      index: baseOptions.index,
      storeDir: baseOptions.storeDir,
    });
    expect(page.goto).toHaveBeenCalledWith('https://doc.test/home.html', {
      waitUntil: 'networkidle',
      timeout: 60_000,
    });
    expect(result).toEqual({
      url: 'https://doc.test/home.html',
      title: '页面标题',
      diagnostics: [],
      screenshot: undefined,
    });
    expect(context.close).toHaveBeenCalled();
    expect(browser.close).toHaveBeenCalled();
  });

  it('按需截图并透传 viewport / timeout', async () => {
    const page = fakePage();
    const context = fakeContext(page);
    const browser = fakeBrowser([context]);
    mockedLaunch.mockResolvedValue(browser as never);

    const result = await renderDocumentPage({
      ...baseOptions,
      screenshot: true,
      viewport: { width: 100, height: 200 },
      timeoutMs: 1234,
    });

    expect(browser.newContext).toHaveBeenCalledWith({
      viewport: { width: 100, height: 200 },
      serviceWorkers: 'block',
    });
    expect(page.goto).toHaveBeenCalledWith('https://doc.test/home.html', {
      waitUntil: 'networkidle',
      timeout: 1234,
    });
    expect(page.screenshot).toHaveBeenCalledWith({ fullPage: true });
    expect(result.screenshot).toEqual(Buffer.from('png'));
  });

  it('keepOpen 时等待浏览器断开且不主动关闭 context', async () => {
    const page = fakePage();
    const context = fakeContext(page);
    const browser = fakeBrowser([context]);
    browser.once.mockImplementation((_event, callback: () => void) => callback());
    mockedLaunch.mockResolvedValue(browser as never);

    await renderDocumentPage({ ...baseOptions, keepOpen: true });

    expect(context.close).not.toHaveBeenCalled();
    expect(browser.close).toHaveBeenCalled();
  });

  it('收集页面异常和失败请求诊断', async () => {
    const page = fakePage();
    const context = fakeContext(page);
    const browser = fakeBrowser([context]);
    mockedLaunch.mockResolvedValue(browser as never);

    const result = await renderDocumentPage(baseOptions);
    const pageError = page.on.mock.calls.find(([event]) => event === 'pageerror')?.[1];
    const requestFailed = page.on.mock.calls.find(([event]) => event === 'requestfailed')?.[1];

    pageError(new Error('boom'));
    requestFailed({
      url: () => 'https://doc.test/a.js',
      failure: () => ({ errorText: 'net::ERR_FAILED' }),
    });
    requestFailed({
      url: () => 'https://doc.test/b.js',
      failure: () => undefined,
    });

    expect(result.diagnostics).toEqual([
      'pageerror: Error: boom',
      'requestfailed: https://doc.test/a.js net::ERR_FAILED',
      'requestfailed: https://doc.test/b.js',
    ]);
  });

  it('浏览器关闭失败不覆盖页面结果', async () => {
    const page = fakePage();
    const context = fakeContext(page);
    const browser = fakeBrowser([context]);
    browser.close.mockRejectedValue(new Error('already closed'));
    mockedLaunch.mockResolvedValue(browser as never);

    await expect(renderDocumentPage(baseOptions)).resolves.toMatchObject({ title: '页面标题' });
  });
});

describe('renderDocumentPages', () => {
  it('逐页使用独立 context 并返回截图', async () => {
    const page1 = fakePage('页面 1');
    const page2 = fakePage('页面 2');
    const context1 = fakeContext(page1);
    const context2 = fakeContext(page2);
    const browser = fakeBrowser([context1, context2]);
    mockedLaunch.mockResolvedValue(browser as never);

    const result = await renderDocumentPages({
      docId: 'doc-1',
      storeDir: '/tmp/store',
      pages: [
        { entry: 'a.html', index: new Map() },
        { entry: 'b.html', index: new Map() },
      ],
      screenshot: true,
    });

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ entry: 'a.html', title: '页面 1' });
    expect(result[0]?.screenshots).toEqual([Buffer.from('png')]);
    expect(result[1]).toMatchObject({ entry: 'b.html', title: '页面 2' });
    expect(context1.close).toHaveBeenCalled();
    expect(context2.close).toHaveBeenCalled();
    expect(browser.close).toHaveBeenCalled();
  });

  it('不截图时 screenshots 为空数组', async () => {
    const page = fakePage();
    const context = fakeContext(page);
    const browser = fakeBrowser([context]);
    mockedLaunch.mockResolvedValue(browser as never);

    const result = await renderDocumentPages({
      docId: 'doc-1',
      storeDir: '/tmp/store',
      pages: [{ entry: 'a.html', index: new Map() }],
    });

    expect(result[0]?.screenshots).toEqual([]);
    expect(page.screenshot).not.toHaveBeenCalled();
  });

  it('收集批量渲染的页面异常诊断', async () => {
    const page = fakePage();
    const context = fakeContext(page);
    const browser = fakeBrowser([context]);
    mockedLaunch.mockResolvedValue(browser as never);

    const result = await renderDocumentPages({
      docId: 'doc-1',
      storeDir: '/tmp/store',
      pages: [{ entry: 'a.html', index: new Map() }],
    });
    const pageError = page.on.mock.calls.find(([event]) => event === 'pageerror')?.[1];
    pageError(new Error('batch boom'));

    expect(result[0]?.diagnostics).toEqual(['pageerror: Error: batch boom']);
  });

  it('批量关闭失败不覆盖渲染结果', async () => {
    const page = fakePage();
    const context = fakeContext(page);
    const browser = fakeBrowser([context]);
    browser.close.mockRejectedValue(new Error('already closed'));
    mockedLaunch.mockResolvedValue(browser as never);

    const result = await renderDocumentPages({
      docId: 'doc-1',
      storeDir: '/tmp/store',
      pages: [{ entry: 'a.html', index: new Map() }],
    });

    expect(result[0]).toMatchObject({ entry: 'a.html', title: '页面标题' });
  });

  it('单页导航失败时关闭 context 和 browser 后继续抛出', async () => {
    const page = fakePage();
    page.goto.mockRejectedValue(new Error('goto failed'));
    const context = fakeContext(page);
    const browser = fakeBrowser([context]);
    mockedLaunch.mockResolvedValue(browser as never);

    await expect(
      renderDocumentPages({
        docId: 'doc-1',
        storeDir: '/tmp/store',
        pages: [{ entry: 'a.html', index: new Map() }],
      }),
    ).rejects.toThrow('goto failed');

    expect(context.close).toHaveBeenCalled();
    expect(browser.close).toHaveBeenCalled();
  });
});
