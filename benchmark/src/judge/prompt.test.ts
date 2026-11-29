import { describe, expect, it } from 'vitest';
import { buildJudgePrompt, parseJudgeOutput } from './prompt';

const pixel = {
  ssim: 0.9,
  blockWorst: 0.7,
  blockMean: 0.85,
  colorSimilarity: 0.9,
  pixelDiffRatio: 0.1,
};

const execution = {
  turns: 5,
  durationMs: 12_000,
  usage: {
    inputTokens: 1000,
    outputTokens: 200,
    cacheReadInputTokens: 300,
    cacheCreationInputTokens: 50,
  },
  totalTokens: 1200,
  totalCostUsd: 0.1,
  toolCalls: 3,
  toolFailures: 1,
  tools: [{ name: 'Bash', calls: 2, failures: 1 }],
  failures: [{ tool: 'Bash', error: 'command failed' }],
  timeline: ['Read:ok', 'Bash:fail'],
};

const process = { score: 8, summary: '执行直接', issues: ['一次无效重试'] };

const page = {
  path: '/login',
  matchedPageId: 'page-1',
  screenshot: '/judge/captures/group-a/login.png',
  pixel,
  dimensions: { layout: 8, visual: 7.5, content: 9, completeness: 8 },
  summary: '整体接近',
  issues: ['按钮颜色偏浅'],
};

describe('buildJudgePrompt', () => {
  it('填入目标组、画板与输出路径', () => {
    const prompt = buildJudgePrompt({
      runId: 'group-a',
      service: 'http://g0:5173',
      sourcePath: '/groups/group-a/project',
      agentStreamPath: '/groups/group-a/agent-stream.jsonl',
      devLogPath: '/groups/group-a/.bench/dev.log',
      runError: '开发服务未就绪（http://g0:5173/）：HTTP 403',
      artboards: [{ id: 'page-1', name: '登录' }],
      viewport: { width: 1440, height: 900 },
      execution,
      outputPath: '/judge/judgments/group-a.json',
      reportPath: '/judge/judgments/group-a.md',
    });

    expect(prompt).toContain('group-a');
    expect(prompt).toContain('http://g0:5173');
    expect(prompt).toContain('/groups/group-a/project');
    expect(prompt).toContain('/groups/group-a/.bench/dev.log');
    expect(prompt).toContain('HTTP 403');
    expect(prompt).toContain('画板「登录」');
    expect(prompt).toContain('/refs/page-1.png');
    expect(prompt).toContain('/judge/judgments/group-a.json');
    expect(prompt).toContain('/judge/judgments/group-a.md');
    expect(prompt).toContain('bench-compare.ts');
    expect(prompt).toContain('工具调用：3（失败 1）');
    expect(prompt).toContain('agent-stream.jsonl');
    expect(prompt).not.toContain('{{');
  });

  it('没有执行轨迹时说明原因', () => {
    const prompt = buildJudgePrompt({
      runId: 'group-a',
      service: 'http://g0:5173',
      sourcePath: '/groups/group-a/project',
      agentStreamPath: '/groups/group-a/agent-stream.jsonl',
      devLogPath: '/groups/group-a/.bench/dev.log',
      artboards: [{ id: 'page-1', name: '登录' }],
      viewport: { width: 1440, height: 900 },
      outputPath: '/judge/judgments/group-a.json',
      reportPath: '/judge/judgments/group-a.md',
    });

    expect(prompt).toContain('本轮没有产生执行轨迹');
    expect(prompt).toContain('本轮运行错误：无');
  });
});

describe('parseJudgeOutput', () => {
  it('解析围栏 JSON 并换算总分', () => {
    const output = parseJudgeOutput(
      [
        '```json',
        JSON.stringify({ pages: [page], process, missingArtboards: ['page-2'] }),
        '```',
      ].join('\n'),
    );

    expect(output.pages[0]?.score).toBe(81.3);
    expect(output.pages[0]?.pixel.ssim).toBe(0.9);
    expect(output.pages[0]?.issues).toEqual(['按钮颜色偏浅']);
    expect(output.process).toEqual(process);
    expect(output.missingArtboards).toEqual(['page-2']);
  });

  it('缺少 pixel 时报错', () => {
    const withoutPixel = {
      path: page.path,
      matchedPageId: page.matchedPageId,
      dimensions: page.dimensions,
      summary: page.summary,
      issues: page.issues,
    };
    expect(() => parseJudgeOutput(JSON.stringify({ pages: [withoutPixel], process }))).toThrow(
      '裁判输出不符合评分结构',
    );
  });

  it('分数越界时报错', () => {
    expect(() =>
      parseJudgeOutput(
        JSON.stringify({
          pages: [{ ...page, dimensions: { ...page.dimensions, layout: 11 } }],
          process,
        }),
      ),
    ).toThrow('裁判输出不符合评分结构');
  });

  it('解析失败态输出', () => {
    const output = parseJudgeOutput(
      JSON.stringify({
        pages: [],
        process: { score: 0, summary: 'agent 未启动', issues: [] },
        missingArtboards: ['page-1'],
        failure: {
          reason: '开发服务未就绪',
          summary: '源码只有起始模板',
          implementedArtboards: ['page-1'],
          issues: ['dev 日志缺失'],
        },
      }),
    );

    expect(output.pages).toEqual([]);
    expect(output.failure).toEqual({
      reason: '开发服务未就绪',
      summary: '源码只有起始模板',
      implementedArtboards: ['page-1'],
      issues: ['dev 日志缺失'],
    });
  });

  it('非 JSON 时报错', () => {
    expect(() => parseJudgeOutput('无法评分')).toThrow('裁判输出不是有效 JSON');
  });
});
