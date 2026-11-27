// CI 专用：构建发布产物并验证其在 Node 下可启动、能完成 MCP 握手。
// 不进 vitest —— 日常测试跑的是 TS 源码，覆盖不到 bundle 产物、shebang 与 stdio 入口。
// 构建在脚本内完成：验证的是本次源码产出的产物，而非工作区残留的旧 dist。
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const ENTRY = 'dist/index.js';
const TIMEOUT_MS = 10_000;

function fail(message: string): never {
  console.error(`[check-dist] FAIL: ${message}`);
  process.exit(1);
}

const build = spawnSync('bun', ['run', 'build'], { stdio: 'inherit' });
if (build.status !== 0) fail(`构建失败（exit=${build.status}）`);
if (!existsSync(ENTRY)) fail(`构建完成但未找到 ${ENTRY}`);

const child = spawn(process.execPath, [ENTRY], {
  stdio: ['pipe', 'pipe', 'pipe'],
  env: { ...process.env, LANHU_COOKIE: 'ci-probe' },
});

const stderr: string[] = [];
child.stderr.on('data', (chunk) => stderr.push(String(chunk)));

// MCP stdio 是换行分隔的 JSON-RPC，握手成功只需响应 initialize
child.stdin.write(
  `${JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'check-dist', version: '1.0.0' },
    },
  })}\n`,
);

const line = await new Promise<string>((resolve, reject) => {
  let buf = '';
  const timer = setTimeout(() => reject(new Error(`超时 ${TIMEOUT_MS}ms`)), TIMEOUT_MS);
  child.stdout.on('data', (chunk) => {
    buf += String(chunk);
    const nl = buf.indexOf('\n');
    if (nl < 0) return;
    clearTimeout(timer);
    resolve(buf.slice(0, nl));
  });
  child.on('exit', (code) => {
    clearTimeout(timer);
    reject(new Error(`进程提前退出（code=${code}）`));
  });
}).catch((e: Error) => fail(`${e.message}\n${stderr.join('')}`));

child.kill();

const response = JSON.parse(line) as { result?: { serverInfo?: { name?: string } } };
if (response.result?.serverInfo?.name !== 'swan-lake') {
  fail(`initialize 响应异常: ${line.slice(0, 300)}`);
}

console.log('[check-dist] PASS: dist 产物在 Node 下完成 MCP 握手');
