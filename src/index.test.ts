import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const entry = fileURLToPath(new URL('./index.ts', import.meta.url));

function runCli(args: string[]) {
  return spawnSync('bun', [entry, ...args], {
    encoding: 'utf8',
    timeout: 20_000,
    env: { ...process.env, SWAN_LAKE_DISABLE_UPDATE_CHECK: '1' },
  });
}

describe('CLI 参数解析', () => {
  it.each(['abc', '70000'])('--http 下 --port %s 非法时报错并退出', (port) => {
    const result = runCli(['--http', '--port', port]);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('无效的 --port');
  });

  it('--no-cookie 未配合 --http 时报错并退出', () => {
    const result = runCli(['--no-cookie']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--no-cookie 仅在 --http 模式下可用');
  });

  it('--screenshot-allow 传纯数字不崩溃', () => {
    const result = runCli(['--http', '--port', 'abc', '--screenshot-allow', '10']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('无效的 --port');
    expect(result.stderr).not.toContain('TypeError');
  });
});
