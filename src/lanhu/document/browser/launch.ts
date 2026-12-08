/**
 * 浏览器定位与启动。
 *
 * 默认只用 Playwright 管理的 Chromium；其它来源必须显式配置：
 *   SWAN_LAKE_BROWSER_EXECUTABLE  指定内核
 *   SWAN_LAKE_BROWSER_CDP         连接已开浏览器
 *   SWAN_LAKE_BROWSER_CHANNEL     chrome | msedge | chromium
 * 多个来源同时配置视为配置错误，不猜优先级。
 */
import { existsSync } from 'node:fs';
import type { Browser } from 'playwright-core';

export type BrowserSource =
  | { kind: 'managed' }
  | { kind: 'executable'; path: string }
  | { kind: 'cdp'; endpoint: string }
  | { kind: 'channel'; channel: 'chrome' | 'msedge' | 'chromium' };

export class BrowserConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrowserConfigError';
  }
}

export class BrowserMissingError extends Error {
  constructor(readonly expectedPath: string) {
    super(
      [
        `未找到 Chromium：${expectedPath}`,
        '本工具不会自动使用系统浏览器。可选：',
        '  npx playwright-core install chromium',
        '  SWAN_LAKE_BROWSER_EXECUTABLE=/path/to/chrome',
        '  SWAN_LAKE_BROWSER_CHANNEL=chrome',
        '  SWAN_LAKE_BROWSER_CDP=http://127.0.0.1:9222',
      ].join('\n'),
    );
    this.name = 'BrowserMissingError';
  }
}

export function resolveBrowserSource(env: NodeJS.ProcessEnv = process.env): BrowserSource {
  const explicit = [
    env.SWAN_LAKE_BROWSER_EXECUTABLE && 'SWAN_LAKE_BROWSER_EXECUTABLE',
    env.SWAN_LAKE_BROWSER_CDP && 'SWAN_LAKE_BROWSER_CDP',
    env.SWAN_LAKE_BROWSER_CHANNEL && 'SWAN_LAKE_BROWSER_CHANNEL',
  ].filter(Boolean);

  if (explicit.length > 1) {
    throw new BrowserConfigError(`浏览器来源配置冲突：${explicit.join(' / ')} 只能设置一个`);
  }
  if (env.SWAN_LAKE_BROWSER_CDP) return { kind: 'cdp', endpoint: env.SWAN_LAKE_BROWSER_CDP };
  if (env.SWAN_LAKE_BROWSER_EXECUTABLE) {
    return { kind: 'executable', path: env.SWAN_LAKE_BROWSER_EXECUTABLE };
  }
  if (env.SWAN_LAKE_BROWSER_CHANNEL) {
    const channel = env.SWAN_LAKE_BROWSER_CHANNEL;
    if (channel !== 'chrome' && channel !== 'msedge' && channel !== 'chromium') {
      throw new BrowserConfigError(`不支持的 SWAN_LAKE_BROWSER_CHANNEL：${channel}`);
    }
    return { kind: 'channel', channel };
  }
  return { kind: 'managed' };
}

export interface LaunchOptions {
  /** 开发时传 false 可以看到浏览器界面；生产默认 true */
  headless?: boolean;
  env?: NodeJS.ProcessEnv;
}

/** 按来源启动浏览器；调用方负责 close() */
export async function launchDocumentBrowser(options: LaunchOptions = {}): Promise<Browser> {
  const { chromium } = await import('playwright-core');
  const source = resolveBrowserSource(options.env);
  const headless = options.headless ?? true;

  switch (source.kind) {
    case 'managed': {
      const executablePath = chromium.executablePath();
      if (!existsSync(executablePath)) throw new BrowserMissingError(executablePath);
      return chromium.launch({ executablePath, headless });
    }
    case 'executable':
      return chromium.launch({ executablePath: source.path, headless });
    case 'channel':
      return chromium.launch({ channel: source.channel, headless });
    case 'cdp':
      return chromium.connectOverCDP(source.endpoint);
  }
}
