import { describe, expect, it } from 'vitest';
import { mapWithConcurrency } from './concurrency';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('mapWithConcurrency', () => {
  it('保持结果顺序', async () => {
    const result = await mapWithConcurrency([30, 10, 20], 2, async (value) => {
      await sleep(value);
      return value * 2;
    });
    expect(result).toEqual([60, 20, 40]);
  });

  it('限制同时在跑的任务数', async () => {
    let active = 0;
    let peak = 0;

    await mapWithConcurrency([1, 2, 3, 4, 5], 2, async () => {
      active++;
      peak = Math.max(peak, active);
      await sleep(5);
      active--;
    });

    expect(peak).toBe(2);
  });

  it('空列表直接返回', async () => {
    expect(await mapWithConcurrency([], 4, async () => 1)).toEqual([]);
  });
});
