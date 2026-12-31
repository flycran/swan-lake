/**
 * 新版本检测：工具入口 kickUpdateCheck 唤起，后台取 npm registry，成功后进入冷却期。
 * getNewerVersion 只读返回待提示的新版本；预览服务通过 getUpdateCheckResult 读取完整状态。
 * 设置环境变量 SWAN_LAKE_DISABLE_UPDATE_CHECK 后 kickUpdateCheck 不发起查询，工具结果里也不会出现新版本提示。
 * 异常在本模块内转化为失败状态，不传播到调用方。
 */
import packageJson from '../package.json';
import type { UpdateCheckResult } from './update-check-status';

const COOLDOWN_MS = 60 * 60_000;
const FETCH_TIMEOUT_MS = 3_000;
const CURRENT_VERSION = packageJson.version;
const REPO_URL = packageJson.repository.url.replace(/^git\+/, '').replace(/\.git$/, '');

let newer: string | undefined;
let lastResult: UpdateCheckResult | undefined;
let nextFetchAt = 0;
let inFlight: Promise<UpdateCheckResult> | undefined;

/** 新版本发布页地址 */
export function releaseUrl(version: string): string {
  return `${REPO_URL}/releases/tag/v${version}`;
}

/** 获取最新版本快照 */
export function getNewerVersion(): string | undefined {
  return newer;
}

/**
 * 发起版本查询
 *
 * 方法即刻返回，不阻塞
 */
export function kickUpdateCheck(): void {
  if (process.env.SWAN_LAKE_DISABLE_UPDATE_CHECK) return;
  if (inFlight || Date.now() < nextFetchAt) return;
  void startCheck();
}

/** 查询并等待更新检查结果；成功结果在冷却期内复用 */
export async function getUpdateCheckResult(): Promise<UpdateCheckResult> {
  if (lastResult && Date.now() < nextFetchAt) return lastResult;
  return startCheck();
}

function startCheck(): Promise<UpdateCheckResult> {
  if (!inFlight) {
    inFlight = runCheck().finally(() => {
      inFlight = undefined;
    });
  }
  return inFlight;
}

async function runCheck(): Promise<UpdateCheckResult> {
  try {
    const url = `https://registry.npmjs.org/${encodeURIComponent(packageJson.name)}/latest`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { accept: 'application/json' },
    });
    if (!res.ok) {
      return { status: 'backend-error', message: `npm registry 返回 HTTP ${res.status}` };
    }
    const version = ((await res.json()) as { version?: unknown }).version;
    if (typeof version !== 'string' || version.length === 0) {
      return { status: 'backend-error', message: 'npm registry 返回的版本号无效' };
    }
    const isNewer = isNewerThanCurrent(version);
    if (isNewer) newer = version;
    lastResult = isNewer
      ? {
          status: 'update-available',
          currentVersion: CURRENT_VERSION,
          latestVersion: version,
          releaseUrl: releaseUrl(version),
        }
      : { status: 'up-to-date', currentVersion: CURRENT_VERSION };
    nextFetchAt = Date.now() + COOLDOWN_MS;
    return lastResult;
  } catch (err) {
    console.error(err);
    return {
      status: 'backend-error',
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

/** 只比较 major.minor.patch 数值段，忽略预发布标签；解析失败视为 0.0.0 */
function isNewerThanCurrent(candidate: string): boolean {
  const parts = (version: string) => {
    const match = /(\d+)\.(\d+)\.(\d+)/.exec(version);
    return [Number(match?.[1]), Number(match?.[2]), Number(match?.[3])].map((n) => n || 0);
  };
  const current = parts(packageJson.version);
  const next = parts(candidate);
  for (let i = 0; i < 3; i += 1) {
    if (next[i] !== current[i]) return (next[i] ?? 0) > (current[i] ?? 0);
  }
  return false;
}
