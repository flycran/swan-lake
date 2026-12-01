/**
 * 新版本检测：工具入口 kickUpdateCheck 唤起，后台取 npm registry，成功后进入冷却期。
 * 结果驻留内存，由 getNewerVersion 只读返回，如何消费由上层决定；
 * 异常在本模块内吞掉，不传播到工具层。SWAN_LAKE_DISABLE_UPDATE_CHECK=1 关闭。
 */
import packageJson from '../package.json';

const COOLDOWN_MS = 60 * 60_000;
const FETCH_TIMEOUT_MS = 3_000;
const DISABLED = ['1', 'true'].includes(process.env.SWAN_LAKE_DISABLE_UPDATE_CHECK ?? '');

let newer: string | undefined;
let lastSuccessAt = 0;
let inFlight: Promise<void> | undefined;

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
  if (DISABLED || inFlight || Date.now() - lastSuccessAt < COOLDOWN_MS) return;
  inFlight = check().finally(() => {
    inFlight = undefined;
  });
}

async function check(): Promise<void> {
  try {
    const url = `https://registry.npmjs.org/${packageJson.name.replace('/', '%2F')}/latest`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { accept: 'application/json' },
    });
    if (!res.ok) return;
    const version = ((await res.json()) as { version?: unknown }).version;
    if (typeof version === 'string' && isNewerThanCurrent(version)) newer = version;
    lastSuccessAt = Date.now();
  } catch (err) {
    console.error(err);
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
