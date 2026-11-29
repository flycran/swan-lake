import { describe, expect, it } from 'vitest';
import type { PageJudge, RunResult } from '../types';
import { aggregate, median, toMarkdown } from './aggregate';

const pixel = {
  ssim: 0.9,
  blockWorst: 0.8,
  blockMean: 0.85,
  colorSimilarity: 0.9,
  pixelDiffRatio: 0.1,
};

function judge(score: number): PageJudge {
  return {
    score,
    dimensions: { layout: 8, visual: 8, content: 8, completeness: 8 },
    summary: '整体接近',
    issues: ['按钮颜色偏浅'],
  };
}

function run(provider: string, scores: number[]): RunResult {
  return {
    runId: provider,
    provider,
    totalPages: 3,
    pages: scores.map((score, index) => ({
      path: `/${index}`,
      screenshot: `page-${index}.png`,
      matchedPageId: `page-${index}`,
      matchedPageName: `画板 ${index}`,
      pixel,
      judge: judge(score),
    })),
  };
}

describe('median', () => {
  it('处理奇偶数量', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});

describe('aggregate', () => {
  it('按方案汇总裁判评分', () => {
    const cells = aggregate([run('a', [80, 90])]);
    expect(cells).toHaveLength(1);
    expect(cells[0]?.judgeScore).toEqual({ median: 85, min: 80, max: 90 });
    expect(cells[0]?.ssim?.median).toBe(0.9);
  });

  it('覆盖度按匹配到的画板去重', () => {
    const value = run('a', [80, 90]);
    value.pages[1]!.matchedPageId = value.pages[0]!.matchedPageId;
    expect(aggregate([value])[0]?.coverage?.median).toBeCloseTo(1 / 3);
  });
});

describe('toMarkdown', () => {
  it('输出汇总表与裁判明细', () => {
    const runs = [run('swan-lake', [80])];
    const markdown = toMarkdown(aggregate(runs), runs);

    expect(markdown).toContain('| 方案 | 状态 |');
    expect(markdown).toContain('裁判评分');
    expect(markdown).toContain('## 裁判评语');
    expect(markdown).toContain('按钮颜色偏浅');
    expect(markdown).toContain('画板 0');
  });

  it('裁判未产出数据时区分是否启用', () => {
    const runs = [run('a', [80])];
    runs[0]!.pages[0]!.judge = undefined;

    expect(toMarkdown(aggregate(runs), runs)).toContain('没有产生可评分的运行结果');
    expect(toMarkdown(aggregate(runs), runs, { judgeEnabled: false })).toContain('未启用裁判评分');
  });

  it('运行失败时裁判总分记 0 并展示原因', () => {
    const failed: RunResult = {
      runId: 'a',
      provider: 'a',
      pages: [],
      totalPages: 3,
      error: '开发服务未就绪：HTTP 403',
      failure: {
        reason: '开发服务未就绪：HTTP 403',
        summary: '源码只有起始模板，没有实现任何画板',
        implementedArtboards: ['page-1'],
        issues: ['dev 日志显示启动失败'],
      },
      process: { score: 0, summary: 'agent 未启动', issues: [] },
    };

    const cells = aggregate([failed]);
    expect(cells[0]?.judgeScore).toEqual({ median: 0, min: 0, max: 0 });

    const markdown = toMarkdown(cells, [failed]);
    expect(markdown).toContain('0.0 (0.0-0.0)');
    expect(markdown).toContain('运行失败（该组裁判总分记 0）');
    expect(markdown).toContain('源码只有起始模板');
    expect(markdown).toContain('dev 日志显示启动失败');
    expect(markdown).not.toContain('未启用裁判评分');
  });

  it('裁判失败时标记状态并保留原因', () => {
    const failed: RunResult = {
      runId: 'a',
      provider: 'a',
      pages: [],
      totalPages: 3,
      judgeError: '裁判超时',
    };

    const markdown = toMarkdown(aggregate([failed]), [failed]);
    expect(markdown).toContain('裁判失败');
    expect(markdown).toContain('裁判未完成：裁判超时');
  });
});
