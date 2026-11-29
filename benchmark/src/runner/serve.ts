/**
 * 开发服务器配置。
 *
 * 模板根目录可用 bench.config.json 覆盖安装与启动命令；端口固定为容器内
 * DEV_PORT，命令里的 $PORT 由 compose 注入。
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const DEV_PORT = 5173;

export interface BenchConfig {
  install: string;
  dev: string;
  /** 等待开发服务器可访问的上限 */
  readyTimeoutMs: number;
}

const DEFAULT_CONFIG: BenchConfig = {
  install: 'npm install',
  dev: 'npm run dev -- --host 0.0.0.0 --port $PORT',
  readyTimeoutMs: 90_000,
};

export async function readBenchConfig(projectDir: string): Promise<BenchConfig> {
  const path = join(projectDir, 'bench.config.json');
  if (!existsSync(path)) return DEFAULT_CONFIG;
  const parsed = JSON.parse(await readFile(path, 'utf8')) as Partial<BenchConfig>;
  return { ...DEFAULT_CONFIG, ...parsed };
}
