/**
 * 批次编排：每个对照组一个独立容器，dev 端口固定在容器内；组与裁判在同一个
 * compose 网络里，裁判通过服务名访问各组。裁判容器挂载所有对照组目录（只读）
 * 与参考图，逐组评价；总裁判在独立网络上，只能读取裁判产出的数据。
 */
import { cp, mkdir, writeFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { stringify } from 'yaml';
import { DEV_PORT } from './serve';

export const JUDGE_SERVICE = 'judge';
export const JUDGE_DIR = '/judge';
export const CHIEF_SERVICE = 'chief';
export const CHIEF_DIR = '/chief';

export interface ComposeGroup {
  runId: string;
  runDir: string;
  service: string;
}

export interface ComposeBatchOptions {
  image: string;
  batchId: string;
  /** 宿主机上的批次目录，挂载到裁判容器的 /judge */
  benchDir: string;
  /** 当前样本的参考图；会复制到批次目录只暴露给裁判 */
  references: Array<{ id: string; path: string }>;
  runDirs: Array<{ runId: string; runDir: string }>;
  uid: number;
  gid: number;
}

export interface ComposeExecOptions {
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  detach?: boolean;
}

export interface ComposeExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface ComposeBatch {
  readonly groups: ComposeGroup[];
  readonly benchDir: string;
  readonly judgeDir: string;
  serviceOf(runId: string): string;
  devUrl(runId: string): string;
  /** 批次目录下的相对路径转换为裁判容器内路径 */
  judgePath(relativePath: string): string;
  up(): Promise<void>;
  down(): Promise<void>;
  exec(
    service: string,
    command: string[],
    options?: ComposeExecOptions,
  ): Promise<ComposeExecResult>;
  waitHttp(runId: string, timeoutMs: number): Promise<void>;
}

export function buildComposeConfig(options: ComposeBatchOptions): string {
  const services: Record<string, unknown> = {};

  options.runDirs.forEach((group, index) => {
    services[`g${index}`] = {
      image: options.image,
      user: `${options.uid}:${options.gid}`,
      working_dir: '/workspace/project',
      command: ['sleep', 'infinity'],
      environment: { HOME: '/tmp', PORT: String(DEV_PORT) },
      // 访问宿主上已运行的 HTTP MCP 服务
      extra_hosts: ['host.docker.internal:host-gateway'],
      // 对照组只能看到自己的 run 目录
      volumes: [{ type: 'bind', source: group.runDir, target: '/workspace' }],
      networks: ['bench'],
    };
  });

  services[JUDGE_SERVICE] = {
    image: options.image,
    user: `${options.uid}:${options.gid}`,
    working_dir: JUDGE_DIR,
    command: ['sleep', 'infinity'],
    environment: { HOME: '/tmp' },
    networks: ['bench'],
    volumes: [
      { type: 'bind', source: options.benchDir, target: JUDGE_DIR },
      {
        type: 'bind',
        source: join(options.benchDir, 'refs'),
        target: '/refs',
        read_only: true,
      },
      ...options.runDirs.map((group) => ({
        type: 'bind',
        source: group.runDir,
        target: `/groups/${group.runId}`,
        read_only: true,
      })),
    ],
  };

  // 总裁判只拿到单组裁判产出的数据，不挂载任何对照组目录或参考图
  services[CHIEF_SERVICE] = {
    image: options.image,
    user: `${options.uid}:${options.gid}`,
    working_dir: CHIEF_DIR,
    command: ['sleep', 'infinity'],
    environment: { HOME: '/tmp' },
    networks: ['chief'],
    volumes: [{ type: 'bind', source: join(options.benchDir, 'chief'), target: CHIEF_DIR }],
  };

  return stringify({ services, networks: { bench: {}, chief: {} } });
}

export async function createComposeBatch(options: ComposeBatchOptions): Promise<ComposeBatch> {
  await mkdir(join(options.benchDir, 'chief'), { recursive: true });
  const refsDir = join(options.benchDir, 'refs');
  await mkdir(refsDir, { recursive: true });
  for (const reference of options.references) {
    await cp(reference.path, join(refsDir, `${reference.id}.png`));
  }

  const file = join(options.benchDir, 'compose.yaml');
  await writeFile(file, buildComposeConfig(options));

  const project = `swan-bench-${options.batchId}`;
  const composeArgs = ['compose', '-p', project, '-f', file];
  const groups = options.runDirs.map((group, index) => ({
    ...group,
    service: `g${index}`,
  }));
  const byRunId = new Map(groups.map((group) => [group.runId, group]));

  const runCaptured = async (command: string[], timeoutMs: number): Promise<ComposeExecResult> => {
    const proc = Bun.spawn(command, {
      cwd: options.benchDir,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const timer = setTimeout(() => proc.kill(), timeoutMs);
    const [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    const exitCode = await proc.exited;
    clearTimeout(timer);
    return { exitCode, stdout, stderr };
  };

  const runCompose = (args: string[], timeoutMs: number): Promise<ComposeExecResult> =>
    runCaptured(['docker', ...composeArgs, ...args], timeoutMs);

  const exec = async (
    service: string,
    command: string[],
    execOptions: ComposeExecOptions = {},
  ): Promise<ComposeExecResult> => {
    const args = ['exec', '-T'];
    if (execOptions.detach === true) args.push('-d');
    for (const [key, value] of Object.entries(execOptions.env ?? {})) {
      if (value !== undefined) args.push('-e', `${key}=${value}`);
    }
    args.push(service, ...command);
    return runCompose(args, execOptions.timeoutMs ?? 300_000);
  };

  const groupOf = (runId: string): ComposeGroup => {
    const group = byRunId.get(runId);
    if (group === undefined) throw new Error(`未知对照组：${runId}`);
    return group;
  };

  // dev 服务按容器 IP 访问：Vite 会拒绝 compose 服务名这类自定义 Host（403）
  const devIps = new Map<string, string>();

  const resolveDevIp = async (service: string): Promise<string> => {
    const found = await runCompose(['ps', '-q', service], 15_000);
    const container = found.stdout.trim().split(/\s+/)[0];
    if (container === undefined || container === '') {
      throw new Error(`找不到服务容器：${service}`);
    }

    const inspected = await runCaptured(
      ['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}', container],
      15_000,
    );
    const ip = inspected.stdout.trim().split(/\s+/)[0];
    if (ip === undefined || ip === '') {
      throw new Error(`无法解析容器 IP：${service}`);
    }
    return ip;
  };

  const devUrlOf = (runId: string): string => {
    const group = groupOf(runId);
    const ip = devIps.get(group.service);
    if (ip === undefined) throw new Error(`容器尚未启动，无法解析 dev 地址：${runId}`);
    return `http://${ip}:${DEV_PORT}`;
  };

  return {
    groups,
    benchDir: options.benchDir,
    judgeDir: JUDGE_DIR,

    serviceOf(runId) {
      return groupOf(runId).service;
    },

    devUrl: devUrlOf,

    judgePath(relativePath) {
      return `${JUDGE_DIR}/${relativePath.split(sep).join('/')}`;
    },

    async up() {
      const result = await runCompose(
        ['up', '-d', '--remove-orphans', '--wait', '--wait-timeout', '60'],
        180_000,
      );
      if (result.exitCode !== 0) {
        throw new Error(`compose up 失败：${result.stderr.trim()}`);
      }
      devIps.clear();
      await Promise.all(
        groups.map(async (group) => {
          devIps.set(group.service, await resolveDevIp(group.service));
        }),
      );
    },

    async down() {
      devIps.clear();
      const result = await runCompose(['down', '--remove-orphans'], 120_000);
      if (result.exitCode !== 0) {
        console.warn(`[bench] compose down 失败：${result.stderr.trim()}`);
      }
    },

    exec,

    async waitHttp(runId, timeoutMs) {
      const url = `${devUrlOf(runId)}/`;
      const result = await exec(
        JUDGE_SERVICE,
        ['bun', '/usr/local/bin/bench-wait.ts', url, String(timeoutMs)],
        { timeoutMs: timeoutMs + 10_000 },
      );
      if (result.exitCode !== 0) {
        throw new Error(
          `开发服务未就绪（${url}）：${result.stderr.trim() || result.stdout.trim()}`,
        );
      }
    },
  };
}
