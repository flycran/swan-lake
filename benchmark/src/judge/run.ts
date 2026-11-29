/**
 * 单个对照组的裁判流程：先读源码定位页面与启动方式，再浏览、截图并调用对比工具。
 */
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type ComposeBatch, JUDGE_SERVICE } from '../runner/compose';
import { resultText, runClaude } from '../runner/docker';
import type { ExecutionSummary, PageResult, ProcessJudge, RunFailureJudge } from '../types';
import { pageSlug } from '../util/page-slug';
import {
  buildJudgePrompt,
  type JudgeArtboard,
  type ParsedJudgePage,
  parseJudgeOutput,
} from './prompt';

export interface JudgeRunOptions {
  batch: ComposeBatch;
  runId: string;
  /** 宿主机上的 run 目录 */
  runDir: string;
  artboards: JudgeArtboard[];
  viewport: { width: number; height: number };
  /** 裁判容器内的源码根目录 */
  sourcePath: string;
  /** 裁判容器内的 agent 轨迹与 dev 日志路径 */
  agentStreamPath: string;
  devLogPath: string;
  /** runner 记录的本轮错误；正常完成时缺失 */
  runError?: string;
  /** agent 未启动时缺失 */
  execution?: ExecutionSummary;
  env: Record<string, string | undefined>;
  model?: string;
  maxTurns: number;
  timeoutMs: number;
}

export interface JudgeRunResult {
  pages: PageResult[];
  process: ProcessJudge | null;
  failure: RunFailureJudge | null;
  report: string | null;
  missingArtboards: string[];
}

async function materializeScreenshot(
  benchDir: string,
  runDir: string,
  pagePath: string,
  containerPath: string | undefined,
): Promise<string> {
  if (containerPath === undefined || !containerPath.startsWith('/judge/')) return '';

  const hostPath = join(benchDir, containerPath.slice('/judge/'.length));
  if (!existsSync(hostPath)) return '';

  const name = `page-${pageSlug(pagePath)}.png`;
  await copyFile(hostPath, join(runDir, name));
  return name;
}

function toPageResult(
  page: ParsedJudgePage,
  artboards: Map<string, string>,
  screenshot: string,
): PageResult {
  const matchedPageId =
    page.matchedPageId !== null && artboards.has(page.matchedPageId) ? page.matchedPageId : null;

  return {
    path: page.path,
    screenshot,
    matchedPageId,
    matchedPageName: matchedPageId === null ? null : (artboards.get(matchedPageId) ?? null),
    pixel: page.pixel,
    judge: {
      score: page.score,
      dimensions: page.dimensions,
      summary: page.summary,
      issues: page.issues,
    },
    judgeError:
      page.matchedPageId !== null && matchedPageId === null
        ? `裁判返回了未知画板 id：${page.matchedPageId}`
        : undefined,
  };
}

export async function judgeRun(options: JudgeRunOptions): Promise<JudgeRunResult> {
  const promptsDir = join(options.batch.benchDir, 'prompts');
  const judgmentsDir = join(options.batch.benchDir, 'judgments');
  await mkdir(promptsDir, { recursive: true });
  await mkdir(judgmentsDir, { recursive: true });

  const outputRelative = join('judgments', `${options.runId}.json`);
  const outputHost = join(options.batch.benchDir, outputRelative);
  const reportRelative = join('judgments', `${options.runId}.md`);
  const reportHost = join(options.batch.benchDir, reportRelative);
  await rm(outputHost, { force: true });
  await rm(reportHost, { force: true });

  const service = options.batch.devUrl(options.runId);
  const prompt = buildJudgePrompt({
    runId: options.runId,
    service,
    sourcePath: options.sourcePath,
    agentStreamPath: options.agentStreamPath,
    devLogPath: options.devLogPath,
    runError: options.runError,
    viewport: options.viewport,
    artboards: options.artboards,
    execution: options.execution,
    outputPath: options.batch.judgePath(outputRelative),
    reportPath: options.batch.judgePath(reportRelative),
  });

  const promptRelative = join('prompts', `${options.runId}.txt`);
  await writeFile(join(options.batch.benchDir, promptRelative), prompt);

  const run = await runClaude({
    batch: options.batch,
    service: JUDGE_SERVICE,
    promptPath: options.batch.judgePath(promptRelative),
    mcpConfigPath: '/judge/judge-mcp.json',
    env: options.env,
    maxTurns: options.maxTurns,
    timeoutMs: options.timeoutMs,
    model: options.model,
    // 多个单组裁判在同一容器内并行，各自使用独立 HOME
    home: `/tmp/judge-${options.runId}`,
  });

  const raw = existsSync(outputHost)
    ? await readFile(outputHost, 'utf8')
    : (resultText(run.json) ?? run.stdout);

  const parsed = parseJudgeOutput(raw);
  const artboards = new Map(options.artboards.map((artboard) => [artboard.id, artboard.name]));

  const pages: PageResult[] = [];
  for (const page of parsed.pages) {
    const screenshot = await materializeScreenshot(
      options.batch.benchDir,
      options.runDir,
      page.path,
      page.screenshot,
    );
    pages.push(toPageResult(page, artboards, screenshot));
  }

  const failure: RunFailureJudge | null =
    parsed.failure === null
      ? null
      : {
          ...parsed.failure,
          implementedArtboards: parsed.failure.implementedArtboards.filter((id) =>
            artboards.has(id),
          ),
        };

  let report: string | null = null;
  if (existsSync(reportHost)) {
    const content = (await readFile(reportHost, 'utf8')).trim();
    if (content !== '') report = content;
  }

  return {
    pages,
    process: parsed.process,
    failure,
    report,
    missingArtboards: parsed.missingArtboards,
  };
}

/** 把裁判结果落到 run 目录，便于单独查看 */
export async function writeJudgeFile(
  runDir: string,
  pages: PageResult[],
  failure?: RunFailureJudge,
): Promise<void> {
  const payload = {
    pages: pages.map((page) => ({
      path: page.path,
      matchedPageId: page.matchedPageId,
      matchedPageName: page.matchedPageName,
      judge: page.judge,
      judgeError: page.judgeError,
    })),
    failure: failure ?? null,
  };
  await writeFile(join(runDir, 'judge.json'), `${JSON.stringify(payload, null, 2)}\n`);
}
