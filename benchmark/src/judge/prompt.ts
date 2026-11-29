/** 裁判提示词与输出解析：提示词模板在 prompts/judge.md */
import { z } from 'zod';
import { renderJudgePrompt } from '../prompts';
import type {
  ExecutionSummary,
  JudgeDimensions,
  PixelMetrics,
  ProcessJudge,
  RunFailureJudge,
} from '../types';

export interface JudgeArtboard {
  id: string;
  name: string;
}

export interface JudgePromptOptions {
  runId: string;
  /** 目标组的 dev 服务地址 */
  service: string;
  /** 裁判容器内的源码根目录 */
  sourcePath: string;
  /** 裁判容器内的 agent 轨迹路径 */
  agentStreamPath: string;
  /** 裁判容器内的 dev 日志路径 */
  devLogPath: string;
  /** runner 记录的本轮错误；正常完成时为 undefined */
  runError?: string;
  viewport: { width: number; height: number };
  artboards: JudgeArtboard[];
  /** agent 执行过程摘要；agent 未启动时缺失 */
  execution?: ExecutionSummary;
  /** 结构化评分输出路径 */
  outputPath: string;
  /** 语义化评价文档输出路径 */
  reportPath: string;
}

const dimensionsSchema = z.object({
  layout: z.number().min(0).max(10),
  visual: z.number().min(0).max(10),
  content: z.number().min(0).max(10),
  completeness: z.number().min(0).max(10),
});

const pixelSchema = z.object({
  ssim: z.number().min(0).max(1),
  blockWorst: z.number().min(0).max(1),
  blockMean: z.number().min(0).max(1),
  colorSimilarity: z.number().min(0).max(1),
  pixelDiffRatio: z.number().min(0).max(1),
});

const pageSchema = z.object({
  path: z.string().min(1),
  matchedPageId: z.string().nullable(),
  screenshot: z.string().optional(),
  pixel: pixelSchema,
  dimensions: dimensionsSchema,
  summary: z.string().min(1),
  issues: z.array(z.string()),
});

const processSchema = z.object({
  score: z.number().min(0).max(10),
  summary: z.string().min(1),
  issues: z.array(z.string()),
});

const failureSchema = z.object({
  reason: z.string().min(1),
  summary: z.string().min(1),
  implementedArtboards: z.array(z.string()).optional(),
  issues: z.array(z.string()).optional(),
});

const outputSchema = z.object({
  pages: z.array(pageSchema),
  process: processSchema.optional(),
  missingArtboards: z.array(z.string()).optional(),
  failure: failureSchema.optional(),
});

export interface ParsedJudgePage {
  path: string;
  matchedPageId: string | null;
  screenshot?: string;
  pixel: PixelMetrics;
  dimensions: JudgeDimensions;
  summary: string;
  issues: string[];
  score: number;
}

export interface ParsedJudgeOutput {
  pages: ParsedJudgePage[];
  process: ProcessJudge | null;
  missingArtboards: string[];
  failure: RunFailureJudge | null;
}

function formatExecution(execution: ExecutionSummary | undefined): string {
  if (execution === undefined) return '本轮没有产生执行轨迹（agent 未启动或未完成）。';

  const tools =
    execution.tools
      .map(
        (tool) =>
          `${tool.name} ${tool.calls} 次${tool.failures > 0 ? `（失败 ${tool.failures}）` : ''}`,
      )
      .join('、') || '无';

  const failures =
    execution.failures.length === 0
      ? '- 无'
      : execution.failures.map((failure) => `- ${failure.tool}：${failure.error}`).join('\n');

  const timeline =
    execution.timeline.length === 0
      ? '无'
      : `${execution.timeline.length > 120 ? '… ' : ''}${execution.timeline.slice(-120).join(' → ')}`;

  return [
    `- 轮数：${execution.turns}`,
    `- 工具调用：${execution.toolCalls}（失败 ${execution.toolFailures}）`,
    `- token：总计 ${execution.totalTokens}（输入 ${execution.usage.inputTokens} / 输出 ${execution.usage.outputTokens} / 缓存读 ${execution.usage.cacheReadInputTokens} / 缓存写 ${execution.usage.cacheCreationInputTokens}）`,
    `- 耗时：${(execution.durationMs / 1000).toFixed(1)}s`,
    `- 工具分布：${tools}`,
    '- 失败调用：',
    failures,
    `- 轨迹摘要：${timeline}`,
  ].join('\n');
}

export function buildJudgePrompt(options: JudgePromptOptions): string {
  const artboards = options.artboards
    .map(
      (artboard) =>
        `- 画板「${artboard.name}」（id: \`${artboard.id}\`）参考图：\`/refs/${artboard.id}.png\``,
    )
    .join('\n');

  return renderJudgePrompt({
    runId: options.runId,
    service: options.service,
    sourcePath: options.sourcePath,
    agentStreamPath: options.agentStreamPath,
    devLogPath: options.devLogPath,
    runError: options.runError === undefined ? '无' : options.runError,
    viewport: `${options.viewport.width}×${options.viewport.height}`,
    width: String(options.viewport.width),
    height: String(options.viewport.height),
    artboards,
    execution: formatExecution(options.execution),
    outputPath: options.outputPath,
    reportPath: options.reportPath,
  });
}

function extractJson(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1] !== undefined) return fenced[1].trim();

  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) return raw.slice(start, end + 1);
  return raw.trim();
}

/** 四维均值换算到 0..100，保留一位小数 */
function scoreOf(dimensions: JudgeDimensions): number {
  const average =
    (dimensions.layout + dimensions.visual + dimensions.content + dimensions.completeness) / 4;
  return Math.round(average * 10 * 10) / 10;
}

export function parseJudgeOutput(raw: string): ParsedJudgeOutput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(raw));
  } catch {
    throw new Error('裁判输出不是有效 JSON');
  }

  const result = outputSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(`裁判输出不符合评分结构：${result.error.issues[0]?.message ?? '未知错误'}`);
  }

  return {
    pages: result.data.pages.map((page) => ({
      path: page.path,
      matchedPageId: page.matchedPageId,
      screenshot: page.screenshot,
      pixel: page.pixel,
      dimensions: page.dimensions,
      summary: page.summary,
      issues: page.issues,
      score: scoreOf(page.dimensions),
    })),
    process: result.data.process ?? null,
    missingArtboards: result.data.missingArtboards ?? [],
    failure:
      result.data.failure === undefined
        ? null
        : {
            reason: result.data.failure.reason,
            summary: result.data.failure.summary,
            implementedArtboards: result.data.failure.implementedArtboards ?? [],
            issues: result.data.failure.issues ?? [],
          },
  };
}
