import { describe, expect, it } from 'vitest';
import type { RunResult } from '../types';
import { buildChiefInput } from './chief';

const run: RunResult = {
  runId: 'swan-lake',
  provider: 'swan-lake',
  providerDescription: '通过 MCP 提供结构化设计信息',
  totalPages: 2,
  pages: [
    {
      path: '/',
      screenshot: 'page-root.png',
      matchedPageId: 'page-1',
      matchedPageName: '首页',
      pixel: {
        ssim: 0.9,
        blockWorst: 0.7,
        blockMean: 0.85,
        colorSimilarity: 0.9,
        pixelDiffRatio: 0.1,
      },
      judge: {
        score: 80,
        dimensions: { layout: 8, visual: 8, content: 8, completeness: 8 },
        summary: '整体接近',
        issues: ['按钮颜色偏浅'],
      },
    },
  ],
};

describe('buildChiefInput', () => {
  it('保留裁判结果、语义化评价与指标，不包含截图路径', () => {
    const input = buildChiefInput(
      [run],
      'demo',
      2,
      { width: 1440, height: 900 },
      new Map([['swan-lake', '## 总体判断\n还原度较高']]),
    );
    const page = input.groups[0]?.pages[0];

    expect(input.sampleId).toBe('demo');
    expect(input.groups[0]?.coverage).toBe(0.5);
    expect(input.groups[0]?.description).toBe('通过 MCP 提供结构化设计信息');
    expect(input.groups[0]?.report).toBe('## 总体判断\n还原度较高');
    expect(page?.judge?.score).toBe(80);
    expect(page?.ssim).toBe(0.9);
    expect(page).not.toHaveProperty('screenshot');
  });
});
