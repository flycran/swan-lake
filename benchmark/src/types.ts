/** 基准的公共数据类型：样本、页面、指标、裁判与运行结果 */
import type { McpServerConfig } from '@anthropic-ai/claude-agent-sdk';

export type { McpServerConfig };

export interface PageDefinition {
  id: string;
  name: string;
  imageId: string;
}

/** 单个样本：一个蓝湖项目 + 任务提示词 + 可选起始模板 */
export interface SampleDefinition {
  id: string;
  /** 项目链接，含 pid */
  design: string;
  /** 任务提示词；与 promptFile 二选一 */
  prompt?: string;
  /** 相对 benchmark/prompts/samples 的提示词文件；与 prompt 二选一 */
  promptFile?: string;
  /** 只跑这些画板（按名称匹配）；缺省时跑项目下全部画板 */
  pages?: string[];
  /** 起始模板仓库，可选；缺省时从空目录开始 */
  template?: string;
  templateRef?: string;
}

export interface PixelMetrics {
  /** 全图平均 SSIM，0..1 */
  ssim: number;
  /** 8×8 网格中最差块的平均 SSIM */
  blockWorst: number;
  blockMean: number;
  /** RGB 直方图相似度，0..1 */
  colorSimilarity: number;
  /** 差异像素占比，0..1 */
  pixelDiffRatio: number;
}

export interface JudgeDimensions {
  /** 布局结构：位置、尺寸、对齐、层级 */
  layout: number;
  /** 视觉还原：颜色、字体、圆角、阴影、图标 */
  visual: number;
  /** 内容与状态：文案、数据、占位、交互态 */
  content: number;
  /** 完整度：缺失、截断、空白 */
  completeness: number;
}

export interface PageJudge {
  /** 四维均值换算为 0..100 */
  score: number;
  dimensions: JudgeDimensions;
  summary: string;
  issues: string[];
}

export interface ExecutionUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
}

export interface ExecutionToolStat {
  name: string;
  calls: number;
  failures: number;
}

export interface ExecutionFailure {
  tool: string;
  error: string;
}

/** agent 执行过程指标：由 stream-json 轨迹汇总 */
export interface ExecutionSummary {
  turns: number;
  durationMs: number;
  usage: ExecutionUsage;
  /** 输入 + 输出 token */
  totalTokens: number;
  totalCostUsd: number | null;
  toolCalls: number;
  toolFailures: number;
  tools: ExecutionToolStat[];
  /** 失败调用的工具与错误摘要 */
  failures: ExecutionFailure[];
  /** 按发生顺序的工具结果摘要，例如 Edit:ok、Bash:fail */
  timeline: string[];
}

/** 裁判对执行过程的质量评分，独立于页面视觉分数 */
export interface ProcessJudge {
  score: number;
  summary: string;
  issues: string[];
}

/** 运行未产出可渲染页面时的静态判定；该组裁判总分按 0 计 */
export interface RunFailureJudge {
  /** 运行失败原因：来自 runner 的错误或裁判自己的观察 */
  reason: string;
  /** 基于源码与日志的说明：实现了什么、缺什么、为什么无法验证 */
  summary: string;
  /** 源码中能确认实现的画板 id */
  implementedArtboards: string[];
  issues: string[];
}

export interface PageResult {
  /** agent 报告的页面路径 */
  path: string;
  /** 截图文件，相对 results/<runId>/ */
  screenshot: string;
  /** 匹配到的设计页面 id；无匹配时为 null */
  matchedPageId: string | null;
  matchedPageName: string | null;
  pixel: PixelMetrics;
  judge?: PageJudge;
  judgeError?: string;
}

export interface RunResult {
  runId: string;
  provider: string;
  /** 方案定位说明，供总裁判理解对照组差异 */
  providerDescription?: string;
  pages: PageResult[];
  /** 项目下的设计页面总数，用于计算覆盖度 */
  totalPages: number;
  error?: string;
  /** 裁判阶段失败；agent 产物仍保留 */
  judgeError?: string;
  /** 设计里有、但应用中没有对应路由的画板 */
  missingArtboards?: string[];
  /** 运行失败时的静态判定；存在时裁判总分记 0 */
  failure?: RunFailureJudge;
  execution?: ExecutionSummary;
  process?: ProcessJudge;
}

/** 被测方案：提供 MCP server；纯截图基线不提供 */
export interface ProviderDefinition {
  id: string;
  /** 方案定位说明，供总裁判理解对照组差异 */
  description?: string;
  mcp: McpServerConfig | null;
  /** 需要复制进 run 目录的本地构建产物；source 相对仓库根 */
  bundle?: { source: string; target: string };
}
