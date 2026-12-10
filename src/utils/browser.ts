/**
 * Playwright 浏览器启动。
 *
 * 默认只用 Playwright 管理的 Chromium；其它来源必须显式配置：
 *   SWAN_LAKE_BROWSER_EXECUTABLE  指定内核
 *   SWAN_LAKE_BROWSER_CDP         连接已开浏览器
 *   SWAN_LAKE_BROWSER_CHANNEL     透传给 Playwright 的 channel
 * 多个来源同时配置视为配置错误，不猜优先级。
 */
import { existsSync } from 'node:fs';
import type { Browser } from 'playwright-core';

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

export interface LaunchOptions {
  /** 开发时传 false 可以看到浏览器界面；生产默认 true */
  headless?: boolean;
  env?: NodeJS.ProcessEnv;
}

/** 按显式配置启动浏览器；channel 语义由 Playwright 定义，这里只透传 */
export async function launchBrowser(options: LaunchOptions = {}): Promise<Browser> {
  const { chromium } = await import('playwright-core');
  const env = options.env ?? process.env;
  const explicit = [
    env.SWAN_LAKE_BROWSER_EXECUTABLE && 'SWAN_LAKE_BROWSER_EXECUTABLE',
    env.SWAN_LAKE_BROWSER_CDP && 'SWAN_LAKE_BROWSER_CDP',
    env.SWAN_LAKE_BROWSER_CHANNEL && 'SWAN_LAKE_BROWSER_CHANNEL',
  ].filter(Boolean);
  if (explicit.length > 1) {
    throw new Error(`浏览器来源配置冲突：${explicit.join(' / ')} 只能设置一个`);
  }

  const headless = options.headless ?? true;
  if (env.SWAN_LAKE_BROWSER_CDP) return chromium.connectOverCDP(env.SWAN_LAKE_BROWSER_CDP);
  if (env.SWAN_LAKE_BROWSER_EXECUTABLE) {
    return chromium.launch({ executablePath: env.SWAN_LAKE_BROWSER_EXECUTABLE, headless });
  }
  if (env.SWAN_LAKE_BROWSER_CHANNEL) {
    return chromium.launch({ channel: env.SWAN_LAKE_BROWSER_CHANNEL, headless });
  }

  const executablePath = chromium.executablePath();
  if (!existsSync(executablePath)) throw new BrowserMissingError(executablePath);
  return chromium.launch({ executablePath, headless });
}
