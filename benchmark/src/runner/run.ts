/**
 * 基准编排：单样本 × 方案。
 *
 * 每个对照组跑在独立 compose 服务里，dev 服务固定监听容器内端口。对照组只负责
 * 实现页面；单组裁判自行浏览、截图并调用对比工具评分，最后由总裁判汇总。
 */
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { cac } from 'cac';
import { runChief } from '../judge/chief';
import { judgeRun, writeJudgeFile } from '../judge/run';
import { renderAgentPrompt, resolveSampleTask } from '../prompts';
import { aggregate, toMarkdown } from '../report/aggregate';
import { discoverPages, fetchReference, loadSample, resolveTemplate } from '../sample';
import type {
  McpServerConfig,
  PageDefinition,
  ProviderDefinition,
  RunResult,
  SampleDefinition,
} from '../types';
import { mapWithConcurrency } from '../util/concurrency';
import { pageSlug } from '../util/page-slug';
import { type ComposeBatch, createComposeBatch } from './compose';
import { runClaude } from './docker';
import { summarizeExecution } from './execution';
import { prepareSandbox, type Sandbox } from './sandbox';
import { DEV_PORT, readBenchConfig } from './serve';

const BENCH_ROOT = resolve(new URL('../..', import.meta.url).pathname);
const REPO_ROOT = resolve(BENCH_ROOT, '..');
const CACHE_ROOT = join(BENCH_ROOT, '.cache');

const PLAYWRIGHT_MCP: McpServerConfig = {
  command: 'playwright-mcp',
  args: ['--headless', '--isolated', '--no-sandbox', '--browser', 'chromium'],
};

/** 容器内 dev 输出落点；宿主对应 runDir/.bench/dev.log */
const DEV_LOG_PATH = '/workspace/.bench/dev.log';

const JUDGE_PLAYWRIGHT_MCP: McpServerConfig = {
  command: 'playwright-mcp',
  args: [
    '--headless',
    '--isolated',
    '--no-sandbox',
    '--browser',
    'chromium',
    '--output-dir',
    '/judge/mcp',
  ],
};

const JUDGE_TIMEOUT_MS = 300_000;
const JUDGE_MAX_TURNS = 12;
const CHIEF_TIMEOUT_MS = 300_000;
const CHIEF_MAX_TURNS = 8;

interface BenchOptions {
  samplePath: string;
  providersPath: string;
  onlyProvider?: string;
  image: string;
  maxTurns: number;
  timeoutMs: number;
  concurrency: number;
  judge: boolean;
  judgeModel?: string;
  judgeConcurrency: number;
  chiefModel?: string;
  keep: boolean;
  outDir: string;
}

interface BenchTask {
  provider: ProviderDefinition;
  runId: string;
  sandbox: Sandbox;
  designSection: string;
}

interface RunContext {
  batch: ComposeBatch;
  viewport: { width: number; height: number };
  totalPages: number;
  sampleTask: string;
  pages: PageDefinition[];
  options: BenchOptions;
}

const PASSTHROUGH_KEYS = new Set(['LANHU_COOKIE', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY']);

/** 凭据与代理由运行者提供；ANTHROPIC_* 覆盖 token、base url 与模型名等约定 */
function collectPassthroughEnv(env: NodeJS.ProcessEnv): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith('ANTHROPIC_') || PASSTHROUGH_KEYS.has(key)) result[key] = value;
  }
  return result;
}

function sanitizeId(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned === '' ? 'provider' : cleaned;
}

function tail(text: string, max = 1200): string {
  const trimmed = text.trim();
  return trimmed.length > max ? trimmed.slice(-max) : trimmed;
}

/** 读取宿主文件末尾，供失败报告引用；不存在时返回空串 */
async function readTail(path: string, max = 2000): Promise<string> {
  if (!existsSync(path)) return '';
  try {
    const content = await readFile(path, 'utf8');
    return content.length > max ? content.slice(-max) : content;
  } catch {
    return '';
  }
}

function mcpConfigFor(provider: ProviderDefinition): string {
  const servers: Record<string, McpServerConfig> = { playwright: PLAYWRIGHT_MCP };
  if (provider.mcp !== null) servers[provider.id] = provider.mcp;
  return `${JSON.stringify({ mcpServers: servers }, null, 2)}\n`;
}

function designSectionFor(pages: PageDefinition[]): string {
  const lines = ['设计图已放在 `/workspace/project/design/`：', ''];
  for (const page of pages) {
    lines.push(`- \`${pageSlug(page.id)}.png\` → 画板「${page.name}」`);
  }
  return lines.join('\n');
}

const MCP_DESIGN_SECTION =
  '使用当前环境中可用的 MCP 工具获取画板的设计信息，包括布局、颜色、字体与切图。\n不要用浏览器访问 lanhuapp.com，该站点需要登录。';

async function writeAgentPrompt(
  task: BenchTask,
  context: RunContext,
  timeoutMs: number,
): Promise<void> {
  const deadlineMs = Date.now() + timeoutMs;
  const prompt = renderAgentPrompt({
    task: context.sampleTask,
    devUrl: `http://127.0.0.1:${DEV_PORT}`,
    timeLimitMinutes: String(Math.max(1, Math.round(timeoutMs / 60_000))),
    deadline: new Date(deadlineMs).toISOString(),
    designSection: task.designSection,
    pages: context.pages.map((page) => `- ${page.name}`).join('\n'),
    viewport: `${context.viewport.width}×${context.viewport.height}`,
  });

  await mkdir(join(task.sandbox.runDir, '.bench'), { recursive: true });
  await writeFile(join(task.sandbox.runDir, '.bench', 'agent-prompt.txt'), prompt);
}

async function runOne(task: BenchTask, context: RunContext): Promise<RunResult> {
  const { options } = context;
  const { sandbox, provider, runId } = task;
  const service = context.batch.serviceOf(runId);

  try {
    const config = await readBenchConfig(sandbox.projectDir);
    if (!existsSync(join(sandbox.projectDir, 'package.json'))) {
      throw new Error('起始项目缺少 package.json；请在样本中配置 template');
    }

    const install = await context.batch.exec(service, ['sh', '-lc', config.install], {
      timeoutMs: 600_000,
    });
    if (install.exitCode !== 0) {
      throw new Error(`install 失败：${tail(install.stderr || install.stdout)}`);
    }

    await mkdir(join(sandbox.runDir, '.bench'), { recursive: true });
    const devLog = join(sandbox.runDir, '.bench', 'dev.log');
    const dev = await context.batch.exec(
      service,
      ['sh', '-lc', `exec ${config.dev} > ${DEV_LOG_PATH} 2>&1`],
      {
        detach: true,
        timeoutMs: 30_000,
      },
    );
    if (dev.exitCode !== 0) {
      throw new Error(`dev 启动失败：${tail(dev.stderr || dev.stdout)}`);
    }
    try {
      await context.batch.waitHttp(runId, config.readyTimeoutMs);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const log = await readTail(devLog);
      throw new Error(log === '' ? message : `${message}\n--- dev.log ---\n${log}`);
    }

    await writeAgentPrompt(task, context, options.timeoutMs);
    const deadline = Math.floor((Date.now() + options.timeoutMs) / 1000);
    const agent = await runClaude({
      batch: context.batch,
      service,
      promptPath: '/workspace/.bench/agent-prompt.txt',
      mcpConfigPath: '/workspace/.bench/mcp.json',
      env: { ...collectPassthroughEnv(process.env), BENCH_DEADLINE: String(deadline) },
      maxTurns: options.maxTurns,
      timeoutMs: options.timeoutMs,
      outputFormat: 'stream-json',
    });

    await writeFile(
      join(sandbox.runDir, 'agent.json'),
      `${JSON.stringify(agent.json ?? { exitCode: agent.exitCode, stderr: agent.stderr }, null, 2)}\n`,
    );
    await writeFile(join(sandbox.runDir, 'agent-stream.jsonl'), agent.stdout);

    const execution = summarizeExecution(agent.events ?? [], agent.json);
    await writeFile(
      join(sandbox.runDir, 'execution.json'),
      `${JSON.stringify(execution, null, 2)}\n`,
    );
    if (agent.exitCode !== 0) {
      // 进程可能因浏览器句柄未释放而超时，产出的代码仍应参与评分
      console.warn(`[bench] ${runId} agent 退出码 ${agent.exitCode}，继续交给裁判`);
    }

    return {
      runId,
      provider: provider.id,
      providerDescription: provider.description,
      pages: [],
      totalPages: context.totalPages,
      execution,
    };
  } catch (error) {
    return {
      runId,
      provider: provider.id,
      providerDescription: provider.description,
      pages: [],
      totalPages: context.totalPages,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function setupTasks(
  sample: SampleDefinition,
  providers: ProviderDefinition[],
  options: BenchOptions,
): Promise<{
  tasks: BenchTask[];
  context: Omit<RunContext, 'batch'>;
  references: Array<{ id: string; path: string }>;
}> {
  const templateDir = await resolveTemplate(sample, CACHE_ROOT);
  const pages = await discoverPages(sample);
  if (pages.length === 0) throw new Error('项目下没有画板');

  const references = await Promise.all(
    pages.map((page) => fetchReference(sample, page, CACHE_ROOT)),
  );
  const viewport = {
    width: Math.max(...references.map((item) => item.width)),
    height: Math.max(...references.map((item) => item.height)),
  };
  const referenceFiles = pages.map((page, index) => {
    const reference = references[index];
    if (reference === undefined) throw new Error('参考图缺失');
    return { id: page.id, path: reference.path };
  });
  const sampleTask = await resolveSampleTask(sample);
  const nonMcpDesignSection = designSectionFor(pages);

  const bases = new Set<string>();
  const tasks: BenchTask[] = [];

  for (const provider of providers) {
    const base = sanitizeId(provider.id);
    if (bases.has(base)) throw new Error(`方案 id 冲突：${provider.id}`);
    bases.add(base);

    const mcpConfig = mcpConfigFor(provider);
    const bundles =
      provider.bundle === undefined
        ? []
        : [{ source: resolve(REPO_ROOT, provider.bundle.source), target: provider.bundle.target }];

    const runId = base;
    const sandbox = await prepareSandbox({
      runId,
      runsRoot: options.outDir,
      templateDir,
      mcpConfig,
      bundles,
    });

    if (provider.mcp === null) {
      const designDir = join(sandbox.projectDir, 'design');
      await mkdir(designDir, { recursive: true });
      for (const [pageIndex, page] of pages.entries()) {
        const reference = references[pageIndex];
        if (reference === undefined) throw new Error('参考图缺失');
        await cp(reference.path, join(designDir, `${pageSlug(page.id)}.png`));
      }
    }

    tasks.push({
      provider,
      runId,
      sandbox,
      designSection: provider.mcp === null ? nonMcpDesignSection : MCP_DESIGN_SECTION,
    });
  }

  return {
    tasks,
    context: {
      viewport,
      totalPages: pages.length,
      sampleTask,
      pages,
      options,
    },
    references: referenceFiles,
  };
}

async function main(): Promise<void> {
  const cli = cac('bench');
  cli
    .option('--sample <path>', '样本配置', { default: join(BENCH_ROOT, 'config/sample.json') })
    .option('--providers <path>', '方案配置', {
      default: join(BENCH_ROOT, 'config/providers.json'),
    })
    .option('--only-provider <id>', '只跑指定方案')
    .option('--image <name>', 'agent 镜像', { default: 'swan-lake-bench:dev' })
    .option('--max-turns <n>', 'agent 工具轮次上限', { default: 60 })
    .option('--timeout <ms>', '单次 agent 超时', { default: 900_000 })
    .option('--concurrency <n>', '同时运行的对照组数量', { default: 4 })
    .option('--no-judge', '跳过单组裁判与总裁判')
    .option('--judge-model <name>', '单组裁判模型；缺省读取 BENCH_JUDGE_MODEL')
    .option('--judge-concurrency <n>', '单组裁判并行数量，0 表示全部并行', { default: 0 })
    .option('--chief-model <name>', '总裁判模型；缺省读取 BENCH_CHIEF_MODEL')
    .option('--keep', '保留 compose 容器')
    .option('--out <dir>', '结果目录', { default: join(BENCH_ROOT, 'results') })
    .help();
  const parsed = cli.parse();
  if (parsed.options.help) process.exit(0);

  const options: BenchOptions = {
    samplePath: String(parsed.options.sample),
    providersPath: String(parsed.options.providers),
    onlyProvider: parsed.options.onlyProvider as string | undefined,
    image: String(parsed.options.image),
    maxTurns: Number(parsed.options.maxTurns),
    timeoutMs: Number(parsed.options.timeout),
    concurrency: Number(parsed.options.concurrency),
    judge: parsed.options.judge !== false,
    judgeModel: (parsed.options.judgeModel as string | undefined) ?? process.env.BENCH_JUDGE_MODEL,
    judgeConcurrency: Number(parsed.options.judgeConcurrency),
    chiefModel: (parsed.options.chiefModel as string | undefined) ?? process.env.BENCH_CHIEF_MODEL,
    keep: parsed.options.keep === true,
    outDir: String(parsed.options.out),
  };

  const sample = await loadSample(options.samplePath);
  const providers = JSON.parse(
    await readFile(options.providersPath, 'utf8'),
  ) as ProviderDefinition[];
  const selectedProviders =
    options.onlyProvider === undefined
      ? providers
      : providers.filter((item) => item.id === options.onlyProvider);

  if (selectedProviders.length === 0) throw new Error('没有匹配的方案');
  if (!process.env.LANHU_COOKIE) {
    throw new Error('未配置 LANHU_COOKIE，无法下载评分用参考图');
  }

  await mkdir(options.outDir, { recursive: true });
  const { tasks, context, references } = await setupTasks(sample, selectedProviders, options);

  const batchId = String(Date.now());
  const benchDir = join(options.outDir, '.bench', batchId);
  await mkdir(benchDir, { recursive: true });
  await writeFile(
    join(benchDir, 'judge-mcp.json'),
    `${JSON.stringify({ mcpServers: { playwright: JUDGE_PLAYWRIGHT_MCP } }, null, 2)}\n`,
  );

  const batch = await createComposeBatch({
    image: options.image,
    batchId,
    benchDir,
    references,
    runDirs: tasks.map((task) => ({ runId: task.runId, runDir: task.sandbox.runDir })),
    uid: process.getuid?.() ?? 1000,
    gid: process.getgid?.() ?? 1000,
  });

  let results: RunResult[] = [];
  try {
    await batch.up();

    results = await mapWithConcurrency(tasks, options.concurrency, async (task) => {
      console.log(`[bench] agent 开始 ${task.runId}`);
      const result = await runOne(task, { ...context, batch });

      if (result.error !== undefined) {
        console.log(`[bench] ${task.runId} 失败：${result.error}`);
      } else {
        console.log(`[bench] ${task.runId} agent 完成`);
      }
      return result;
    });

    const judgeReports = new Map<string, string | null>();
    if (options.judge) {
      const judgeLimit =
        options.judgeConcurrency > 0 ? options.judgeConcurrency : Math.max(1, results.length);
      await mapWithConcurrency(results, judgeLimit, async (result) => {
        const runId = result.runId;
        const runDir = join(options.outDir, runId);
        console.log(`[bench] 裁判开始 ${runId}`);
        try {
          const judged = await judgeRun({
            batch,
            runId,
            runDir,
            artboards: context.pages.map((page) => ({ id: page.id, name: page.name })),
            viewport: context.viewport,
            sourcePath: `/groups/${runId}/project`,
            agentStreamPath: `/groups/${runId}/agent-stream.jsonl`,
            devLogPath: `/groups/${runId}/.bench/dev.log`,
            runError: result.error,
            execution: result.execution,
            env: collectPassthroughEnv(process.env),
            model: options.judgeModel,
            maxTurns: JUDGE_MAX_TURNS,
            timeoutMs: JUDGE_TIMEOUT_MS,
          });
          result.pages = judged.pages;
          if (judged.process !== null) result.process = judged.process;
          result.failure = judged.failure ?? undefined;
          result.missingArtboards = judged.missingArtboards;
          judgeReports.set(runId, judged.report);
          console.log(`[bench] 裁判完成 ${runId}`);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          result.judgeError = message;
          judgeReports.set(runId, null);
          console.log(`[bench] 裁判失败 ${runId}：${message}`);
        }
      });
    }

    for (const result of results) {
      const dir = join(options.outDir, result.runId);
      await mkdir(dir, { recursive: true });
      if (options.judge) await writeJudgeFile(dir, result.pages, result.failure);
      const report = judgeReports.get(result.runId);
      if (report !== undefined && report !== null) {
        await writeFile(join(dir, 'judge-report.md'), `${report}\n`);
      }
      await writeFile(join(dir, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
    }

    let chiefReport: string | null = null;
    if (
      options.judge &&
      results.some(
        (result) =>
          result.failure !== undefined || result.pages.some((page) => page.judge !== undefined),
      )
    ) {
      console.log('[bench] 总裁判开始');
      try {
        chiefReport = await runChief({
          batch,
          results,
          sampleId: sample.id,
          totalPages: context.totalPages,
          viewport: context.viewport,
          reports: judgeReports,
          env: collectPassthroughEnv(process.env),
          model: options.chiefModel,
          maxTurns: CHIEF_MAX_TURNS,
          timeoutMs: CHIEF_TIMEOUT_MS,
        });
        console.log('[bench] 总裁判完成');
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.log(`[bench] 总裁判失败：${message}`);
      }
    }

    const base = toMarkdown(aggregate(results), results, { judgeEnabled: options.judge });
    const markdown =
      chiefReport === null ? `${base}\n` : `${base}\n\n## 总裁判报告\n\n${chiefReport.trim()}\n`;
    await writeFile(join(options.outDir, 'report.md'), markdown);
    if (chiefReport !== null) {
      await writeFile(join(options.outDir, 'chief-report.md'), `${chiefReport.trim()}\n`);
    }
    console.log(markdown);
  } finally {
    if (!options.keep) await batch.down();
  }
}

await main();
