import { describe, expect, it } from 'vitest';
import { summarizeExecution } from './execution';

const events = [
  { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Read' }] } },
  {
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: false }] },
  },
  { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't2', name: 'Bash' }] } },
  {
    type: 'user',
    message: {
      content: [
        { type: 'tool_result', tool_use_id: 't2', is_error: true, content: 'command failed' },
      ],
    },
  },
  { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't3', name: 'Edit' }] } },
];

const result = {
  type: 'result',
  num_turns: 5,
  duration_ms: 12_000,
  total_cost_usd: 0.1,
  usage: {
    input_tokens: 1000,
    output_tokens: 200,
    cache_read_input_tokens: 300,
    cache_creation_input_tokens: 50,
  },
};

describe('summarizeExecution', () => {
  it('汇总轮数、工具调用、失败与 token', () => {
    const summary = summarizeExecution(events, result);

    expect(summary.turns).toBe(5);
    expect(summary.toolCalls).toBe(3);
    expect(summary.toolFailures).toBe(1);
    expect(summary.tools).toEqual([
      { name: 'Read', calls: 1, failures: 0 },
      { name: 'Bash', calls: 1, failures: 1 },
      { name: 'Edit', calls: 1, failures: 0 },
    ]);
    expect(summary.failures).toEqual([{ tool: 'Bash', error: 'command failed' }]);
    expect(summary.timeline).toEqual(['Read:ok', 'Bash:fail']);
    expect(summary.usage.inputTokens).toBe(1000);
    expect(summary.usage.outputTokens).toBe(200);
    expect(summary.totalTokens).toBe(1200);
    expect(summary.totalCostUsd).toBe(0.1);
  });

  it('缺少 result 事件时用 assistant 消息数作为轮数', () => {
    const summary = summarizeExecution(events, null);
    expect(summary.turns).toBe(3);
    expect(summary.usage.inputTokens).toBe(0);
    expect(summary.totalCostUsd).toBeNull();
  });
});
