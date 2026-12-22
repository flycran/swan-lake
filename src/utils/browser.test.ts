import { chromium } from 'playwright-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserMissingError, launchBrowser } from './browser';

vi.mock('playwright-core', () => ({
  chromium: {
    launch: vi.fn(),
    connectOverCDP: vi.fn(),
    executablePath: vi.fn(),
  },
}));

const mockedChromium = vi.mocked(chromium);

const fakeBrowser = { close: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  mockedChromium.launch.mockResolvedValue(fakeBrowser as never);
  mockedChromium.connectOverCDP.mockResolvedValue(fakeBrowser as never);
  mockedChromium.executablePath.mockReturnValue(process.execPath);
});

describe('launchBrowser', () => {
  it('多个浏览器来源同时配置时报错', async () => {
    await expect(
      launchBrowser({
        env: {
          SWAN_LAKE_BROWSER_EXECUTABLE: '/chrome',
          SWAN_LAKE_BROWSER_CDP: 'http://127.0.0.1:9222',
        },
      }),
    ).rejects.toThrow('浏览器来源配置冲突');
  });

  it('优先连接 CDP', async () => {
    const browser = await launchBrowser({
      env: { SWAN_LAKE_BROWSER_CDP: 'http://127.0.0.1:9222' },
    });

    expect(mockedChromium.connectOverCDP).toHaveBeenCalledWith('http://127.0.0.1:9222');
    expect(browser).toBe(fakeBrowser);
  });

  it('指定 executablePath 时直接启动', async () => {
    await launchBrowser({
      env: { SWAN_LAKE_BROWSER_EXECUTABLE: '/custom/chrome' },
      headless: false,
    });

    expect(mockedChromium.launch).toHaveBeenCalledWith({
      executablePath: '/custom/chrome',
      headless: false,
    });
  });

  it('指定 channel 时直接启动', async () => {
    await launchBrowser({ env: { SWAN_LAKE_BROWSER_CHANNEL: 'chrome' } });

    expect(mockedChromium.launch).toHaveBeenCalledWith({ channel: 'chrome', headless: true });
  });

  it('默认使用 Playwright 自带 Chromium', async () => {
    await launchBrowser({ env: {} });

    expect(mockedChromium.executablePath).toHaveBeenCalled();
    expect(mockedChromium.launch).toHaveBeenCalledWith({
      executablePath: process.execPath,
      headless: true,
    });
  });

  it('未传 env 时读取 process.env', async () => {
    vi.stubEnv('SWAN_LAKE_BROWSER_EXECUTABLE', '');
    vi.stubEnv('SWAN_LAKE_BROWSER_CDP', '');
    vi.stubEnv('SWAN_LAKE_BROWSER_CHANNEL', '');
    try {
      await launchBrowser();
      expect(mockedChromium.executablePath).toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('默认 Chromium 不存在时抛出 BrowserMissingError', async () => {
    mockedChromium.executablePath.mockReturnValue('/missing/chromium');

    await expect(launchBrowser({ env: {} })).rejects.toMatchObject({
      name: 'BrowserMissingError',
      expectedPath: '/missing/chromium',
    });
    await expect(launchBrowser({ env: {} })).rejects.toBeInstanceOf(BrowserMissingError);
  });
});
