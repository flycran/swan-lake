/** 从 Claude Code stream-json 事件中汇总执行过程指标 */
import type { ExecutionFailure, ExecutionSummary, ExecutionToolStat } from '../types';

interface UsageLike {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

interface ContentBlock {
  type?: string;
  id?: string;
  name?: string;
  tool_use_id?: string;
  is_error?: boolean;
  content?: unknown;
}

interface StreamEvent {
  type?: string;
  message?: { content?: ContentBlock[] };
  usage?: UsageLike;
  num_turns?: number;
  duration_ms?: number;
  total_cost_usd?: number;
}

const MAX_FAILURES = 20;
const MAX_TIMELINE = 500;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function eventOf(value: unknown): StreamEvent | null {
  const record = asRecord(value);
  if (record === null) return null;

  const message = asRecord(record.message);
  const content = message?.content;
  return {
    type: typeof record.type === 'string' ? record.type : undefined,
    message:
      message === null
        ? undefined
        : {
            content: Array.isArray(content) ? (content as ContentBlock[]) : undefined,
          },
    usage: asRecord(record.usage) as UsageLike | undefined,
    num_turns: typeof record.num_turns === 'number' ? record.num_turns : undefined,
    duration_ms: typeof record.duration_ms === 'number' ? record.duration_ms : undefined,
    total_cost_usd: typeof record.total_cost_usd === 'number' ? record.total_cost_usd : undefined,
  };
}

function errorText(block: ContentBlock): string {
  const content = block.content;
  if (typeof content === 'string') return content.slice(0, 300);
  if (Array.isArray(content)) {
    const text = content
      .map((item) => {
        const record = asRecord(item);
        return typeof record?.text === 'string' ? record.text : '';
      })
      .join(' ')
      .trim();
    return text.slice(0, 300);
  }
  return '';
}

export function summarizeExecution(events: unknown[], resultJson: unknown): ExecutionSummary {
  const names = new Map<string, string>();
  const tools = new Map<string, ExecutionToolStat>();
  const failures: ExecutionFailure[] = [];
  const timeline: string[] = [];
  let assistantMessages = 0;
  let toolCalls = 0;
  let toolFailures = 0;

  for (const raw of events) {
    const event = eventOf(raw);
    if (event === null) continue;

    if (event.type === 'assistant') assistantMessages++;

    for (const block of event.message?.content ?? []) {
      if (block.type === 'tool_use') {
        const name = block.name ?? 'unknown';
        toolCalls++;
        if (block.id !== undefined) names.set(block.id, name);
        const stat = tools.get(name) ?? { name, calls: 0, failures: 0 };
        stat.calls++;
        tools.set(name, stat);
      }

      if (block.type === 'tool_result') {
        const name =
          (block.tool_use_id === undefined ? undefined : names.get(block.tool_use_id)) ?? 'unknown';
        const ok = block.is_error !== true;
        if (timeline.length < MAX_TIMELINE) timeline.push(`${name}:${ok ? 'ok' : 'fail'}`);

        if (!ok) {
          toolFailures++;
          const stat = tools.get(name) ?? { name, calls: 0, failures: 0 };
          stat.failures++;
          tools.set(name, stat);
          if (failures.length < MAX_FAILURES) {
            failures.push({ tool: name, error: errorText(block) });
          }
        }
      }
    }
  }

  const result = eventOf(resultJson);
  const usage = result?.usage;
  const inputTokens = usage?.input_tokens ?? 0;
  const outputTokens = usage?.output_tokens ?? 0;

  return {
    turns: result?.num_turns ?? assistantMessages,
    durationMs: result?.duration_ms ?? 0,
    usage: {
      inputTokens,
      outputTokens,
      cacheReadInputTokens: usage?.cache_read_input_tokens ?? 0,
      cacheCreationInputTokens: usage?.cache_creation_input_tokens ?? 0,
    },
    totalTokens: inputTokens + outputTokens,
    totalCostUsd: result?.total_cost_usd ?? null,
    toolCalls,
    toolFailures,
    tools: [...tools.values()].sort((a, b) => b.calls - a.calls),
    failures,
    timeline,
  };
}
