/**
 * 总裁判：只读取各组裁判的结构化结果，不接触截图、设计图或对照组目录。
 * 输出一份跨方案对比报告。
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderChiefPrompt } from '../prompts';
import { CHIEF_SERVICE, type ComposeBatch } from '../runner/compose';
import { resultText, runClaude } from '../runner/docker';
import type {
  ExecutionSummary,
  PageJudge,
  ProcessJudge,
  RunFailureJudge,
  RunResult,
} from '../types';

interface ChiefPage {
  path: string;
  matchedPage: string | null;
  ssim: number;
  blockWorst: number;
  judge: PageJudge | null;
  judgeError?: string;
}

interface ChiefGroup {
  provider: string;
  /** 方案定位说明：告诉总裁判各组到底在比较什么 */
  description: string | null;
  runId: string;
  error?: string;
  /** 运行失败时的静态判定；没有可渲染页面时存在 */
  failure: RunFailureJudge | null;
  coverage: number;
  /** 单组裁判产出的语义化评价文档 */
  report: string | null;
  process: ProcessJudge | null;
  execution: ExecutionSummary | null;
  pages: ChiefPage[];
}

export interface ChiefInput {
  sampleId: string;
  totalPages: number;
  viewport: { width: number; height: number };
  groups: ChiefGroup[];
}

function coverageOf(run: RunResult): number {
  const matched = new Set(
    run.pages.flatMap((page) => (page.matchedPageId === null ? [] : [page.matchedPageId])),
  );
  return run.totalPages > 0 ? matched.size / run.totalPages : 0;
}

export function buildChiefInput(
  results: RunResult[],
  sampleId: string,
  totalPages: number,
  viewport: { width: number; height: number },
  reports: Map<string, string | null>,
): ChiefInput {
  return {
    sampleId,
    totalPages,
    viewport,
    groups: results.map((run) => ({
      provider: run.provider,
      description: run.providerDescription ?? null,
      runId: run.runId,
      error: run.error,
      failure: run.failure ?? null,
      coverage: coverageOf(run),
      report: reports.get(run.runId) ?? null,
      process: run.process ?? null,
      execution: run.execution ?? null,
      pages: run.pages.map((page) => ({
        path: page.path,
        matchedPage: page.matchedPageName ?? page.matchedPageId,
        ssim: page.pixel.ssim,
        blockWorst: page.pixel.blockWorst,
        judge: page.judge ?? null,
        judgeError: page.judgeError,
      })),
    })),
  };
}

export interface ChiefRunOptions {
  batch: ComposeBatch;
  results: RunResult[];
  sampleId: string;
  totalPages: number;
  viewport: { width: number; height: number };
  /** runId → 单组裁判的语义化评价文档 */
  reports: Map<string, string | null>;
  env: Record<string, string | undefined>;
  model?: string;
  maxTurns: number;
  timeoutMs: number;
}

export async function runChief(options: ChiefRunOptions): Promise<string> {
  const chiefDir = join(options.batch.benchDir, 'chief');
  await mkdir(chiefDir, { recursive: true });

  const input = buildChiefInput(
    options.results,
    options.sampleId,
    options.totalPages,
    options.viewport,
    options.reports,
  );
  await writeFile(join(chiefDir, 'input.json'), `${JSON.stringify(input, null, 2)}\n`);
  await writeFile(join(chiefDir, 'mcp.json'), `${JSON.stringify({ mcpServers: {} })}\n`);

  const outputHost = join(chiefDir, 'report.md');
  await rm(outputHost, { force: true });

  await writeFile(
    join(chiefDir, 'chief-prompt.txt'),
    renderChiefPrompt({
      inputPath: '/chief/input.json',
      outputPath: '/chief/report.md',
      sampleId: options.sampleId,
      totalPages: String(options.totalPages),
    }),
  );

  const run = await runClaude({
    batch: options.batch,
    service: CHIEF_SERVICE,
    promptPath: '/chief/chief-prompt.txt',
    mcpConfigPath: '/chief/mcp.json',
    env: options.env,
    maxTurns: options.maxTurns,
    timeoutMs: options.timeoutMs,
    model: options.model,
  });

  if (existsSync(outputHost)) {
    const report = (await readFile(outputHost, 'utf8')).trim();
    if (report !== '') return report;
  }

  const fallback = resultText(run.json)?.trim();
  if (fallback !== undefined && fallback !== '') return fallback;

  throw new Error(run.stderr.trim() || `总裁判退出码 ${run.exitCode}`);
}
