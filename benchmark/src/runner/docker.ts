/**
 * 在 compose 容器里执行 Claude Code。
 *
 * 提示词先落到挂载目录，容器内用 `claude -p "$(cat ...)"` 读取，避免长参数
 * 与转义问题；超时由容器内 `timeout` 保证，宿主进程超时只是兜底。
 */
import type { ComposeBatch } from './compose';

export interface ClaudeRunOptions {
  batch: ComposeBatch;
  service: string;
  /** 容器内提示词文件路径 */
  promptPath: string;
  /** 容器内 MCP 配置路径 */
  mcpConfigPath: string;
  env: Record<string, string | undefined>;
  maxTurns: number;
  timeoutMs: number;
  /** Claude Code 模型；缺省沿用环境配置 */
  model?: string;
  /** 容器内独立的 HOME；同一容器里并行跑多个会话时避免状态冲突 */
  home?: string;
  /** stream-json 用于汇总执行轨迹；缺省为单次 JSON 输出 */
  outputFormat?: 'json' | 'stream-json';
}

export interface ClaudeRun {
  exitCode: number;
  stdout: string;
  stderr: string;
  /** Claude Code 的最终结果对象；解析失败时为 null */
  json: unknown;
  /** stream-json 事件；非 stream 模式为 undefined */
  events?: unknown[];
}

function parseEvents(stdout: string): unknown[] {
  const events: unknown[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      events.push(JSON.parse(trimmed));
    } catch {
      // 截断或非 JSON 行直接跳过
    }
  }
  return events;
}

export async function runClaude(options: ClaudeRunOptions): Promise<ClaudeRun> {
  const seconds = Math.max(1, Math.ceil(options.timeoutMs / 1000));
  const outputFormat =
    options.outputFormat === 'stream-json'
      ? '--output-format stream-json --verbose'
      : '--output-format json';
  const script = `mkdir -p "$HOME" && exec timeout -k 5 "$BENCH_TIMEOUT_SECONDS" claude -p "$(cat ${options.promptPath})" --mcp-config ${options.mcpConfigPath} --strict-mcp-config ${outputFormat} --max-turns ${options.maxTurns} --permission-mode bypassPermissions \${CLAUDE_MODEL:+--model "$CLAUDE_MODEL"}`;
  const command = ['sh', '-lc', script];

  const result = await options.batch.exec(options.service, command, {
    env: {
      ...options.env,
      HOME: options.home,
      BENCH_TIMEOUT_SECONDS: String(seconds),
      CLAUDE_MODEL: options.model ?? '',
    },
    timeoutMs: options.timeoutMs + 15_000,
  });

  let json: unknown = null;
  let events: unknown[] | undefined;

  if (options.outputFormat === 'stream-json') {
    events = parseEvents(result.stdout);
    json =
      events.findLast(
        (event) =>
          event !== null &&
          typeof event === 'object' &&
          (event as { type?: unknown }).type === 'result',
      ) ?? null;
  } else {
    try {
      json = JSON.parse(result.stdout);
    } catch {
      // 保留原始输出供调用方诊断
    }
  }

  return {
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
    json,
    events,
  };
}

/** 从 Claude Code 的 JSON 输出中取出最终文本；解析失败返回 null */
export function resultText(json: unknown): string | null {
  if (json === null || typeof json !== 'object') return null;
  const value = (json as { result?: unknown }).result;
  return typeof value === 'string' ? value : null;
}
