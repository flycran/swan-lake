/**
 * 报告聚合：按方案汇总多次运行。
 *
 * 一次运行可能覆盖多个页面：页面 SSIM 与裁判评分汇总所有已实现页面，
 * 覆盖度为「实现页面数 / 项目设计页面数」。
 */
import type { PageResult, RunResult } from '../types';

interface MetricSummary {
  median: number;
  min: number;
  max: number;
}

interface CellSummary {
  provider: string;
  errors: number;
  judgeFailed: boolean;
  ssim: MetricSummary | null;
  blockWorst: MetricSummary | null;
  coverage: MetricSummary | null;
  judgeScore: MetricSummary | null;
  processScore: MetricSummary | null;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!;
}

function summarize(values: number[]): MetricSummary | null {
  if (values.length === 0) return null;
  return { median: median(values), min: Math.min(...values), max: Math.max(...values) };
}

export function aggregate(runs: RunResult[]): CellSummary[] {
  return runs
    .map((run) => {
      const judgeScores = run.pages.flatMap((page) =>
        page.judge === undefined ? [] : [page.judge.score],
      );
      // 运行失败也要有结论：没有可渲染页面时该组裁判总分记 0
      if (judgeScores.length === 0 && run.failure !== undefined) judgeScores.push(0);
      const matched = new Set(
        run.pages.flatMap((page) => (page.matchedPageId === null ? [] : [page.matchedPageId])),
      );
      const coverage = run.totalPages > 0 ? matched.size / run.totalPages : 0;

      return {
        provider: run.provider,
        errors: run.error === undefined ? 0 : 1,
        judgeFailed: run.judgeError !== undefined,
        ssim: summarize(run.pages.map((page) => page.pixel.ssim)),
        blockWorst: summarize(run.pages.map((page) => page.pixel.blockWorst)),
        coverage: summarize([coverage]),
        judgeScore: summarize(judgeScores),
        processScore: summarize(run.process === undefined ? [] : [run.process.score]),
      };
    })
    .sort((a, b) => a.provider.localeCompare(b.provider));
}

function range(metric: MetricSummary | null): string {
  return metric === null
    ? '-'
    : `${metric.median.toFixed(3)} (${metric.min.toFixed(3)}-${metric.max.toFixed(3)})`;
}

function plain(metric: MetricSummary | null): string {
  return metric === null ? '-' : metric.median.toFixed(3);
}

function scoreRange(metric: MetricSummary | null): string {
  return metric === null
    ? '-'
    : `${metric.median.toFixed(1)} (${metric.min.toFixed(1)}-${metric.max.toFixed(1)})`;
}

function cell(text: string): string {
  return text.replaceAll('|', '\\|');
}

function summaryTable(cells: CellSummary[]): string {
  const header =
    '| 方案 | 状态 | 页面 SSIM（中位/范围） | 最差块 | 覆盖度 | 裁判评分（中位/范围） | 执行分 |';
  const separator = '| --- | --- | --- | --- | --- | --- | --- |';
  const rows = cells.map((item) =>
    [
      `| ${cell(item.provider)}`,
      item.errors > 0 ? '失败' : item.judgeFailed ? '裁判失败' : '正常',
      range(item.ssim),
      plain(item.blockWorst),
      item.coverage === null ? '-' : `${Math.round(item.coverage.median * 100)}%`,
      scoreRange(item.judgeScore),
      item.processScore === null ? '-' : item.processScore.median.toFixed(1),
    ]
      .join(' | ')
      .concat(' |'),
  );
  return [header, separator, ...rows].join('\n');
}

function judgeRow(page: PageResult): string {
  const judge = page.judge;
  return [
    `| \`${page.path}\``,
    page.matchedPageName ?? page.matchedPageId ?? '-',
    page.pixel.ssim.toFixed(3),
    judge?.dimensions.layout ?? '-',
    judge?.dimensions.visual ?? '-',
    judge?.dimensions.content ?? '-',
    judge?.dimensions.completeness ?? '-',
    judge?.score.toFixed(1) ?? '-',
  ]
    .join(' | ')
    .concat(' |');
}

function judgeDetails(runs: RunResult[], judgeEnabled: boolean): string {
  const judged = runs.filter(
    (run) =>
      run.judgeError !== undefined ||
      run.failure !== undefined ||
      run.pages.some((page) => page.judge !== undefined || page.judgeError !== undefined),
  );
  if (judged.length === 0) {
    return judgeEnabled
      ? '## 裁判评语\n\n裁判已启用，但没有产生可评分的运行结果。'
      : '## 裁判评语\n\n未启用裁判评分。';
  }

  const sections = judged
    .sort((a, b) => a.provider.localeCompare(b.provider))
    .map((run) => {
      const lines = [`### ${run.provider}`, ''];

      if (run.pages.length > 0) {
        lines.push(
          '| 页面 | 匹配画板 | SSIM | 布局 | 视觉 | 内容 | 完整 | 总分 |',
          '| --- | --- | --- | --- | --- | --- | --- | --- |',
          ...run.pages.map(judgeRow),
        );
      }

      if (run.failure !== undefined) {
        lines.push(
          '',
          `- 运行失败（该组裁判总分记 0）：${run.failure.reason}`,
          `- 静态评价：${run.failure.summary}`,
        );
        if (run.failure.implementedArtboards.length > 0) {
          lines.push(`- 源码中可见的实现：${run.failure.implementedArtboards.join('、')}`);
        }
        for (const issue of run.failure.issues) lines.push(`  - ${issue}`);
      }

      for (const page of run.pages) {
        if (page.judge !== undefined) {
          lines.push('', `- \`${page.path}\`：${page.judge.summary}`);
          for (const issue of page.judge.issues) lines.push(`  - ${issue}`);
        } else if (page.judgeError !== undefined) {
          lines.push('', `- \`${page.path}\`：${page.judgeError}`);
        }
      }
      if (run.process !== undefined) {
        lines.push('', `- 执行过程（${run.process.score.toFixed(1)}）：${run.process.summary}`);
        for (const issue of run.process.issues) lines.push(`  - ${issue}`);
      }
      if (run.missingArtboards !== undefined && run.missingArtboards.length > 0) {
        lines.push('', `- 缺失画板：${run.missingArtboards.join('、')}`);
      }
      if (run.judgeError !== undefined) {
        lines.push('', `- 裁判未完成：${run.judgeError}`);
      }
      return lines.join('\n');
    });

  return ['## 裁判评语', ...sections].join('\n\n');
}

function executionTable(runs: RunResult[]): string | null {
  const rows = runs.flatMap((run) => {
    const execution = run.execution;
    if (execution === undefined) return [];
    return [
      [
        `| ${cell(run.provider)}`,
        run.process === undefined ? '-' : run.process.score.toFixed(1),
        String(execution.turns),
        String(execution.toolCalls),
        String(execution.toolFailures),
        String(execution.usage.inputTokens),
        String(execution.usage.outputTokens),
        String(execution.totalTokens),
        `${(execution.durationMs / 1000).toFixed(1)}s`,
      ]
        .join(' | ')
        .concat(' |'),
    ];
  });

  if (rows.length === 0) return null;
  return [
    '## 执行效率',
    '',
    '| 方案 | 执行分 | 轮数 | 工具调用 | 失败 | 输入 token | 输出 token | 总 token | 耗时 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

export function toMarkdown(
  cells: CellSummary[],
  runs: RunResult[],
  options: { judgeEnabled?: boolean } = {},
): string {
  return [
    summaryTable(cells),
    executionTable(runs),
    judgeDetails(runs, options.judgeEnabled ?? true),
  ]
    .filter((section): section is string => section !== null)
    .join('\n\n');
}
