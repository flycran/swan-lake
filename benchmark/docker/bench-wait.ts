// 等待某个 dev 服务可访问；在裁判容器内执行，超时退出码非 0
const [url, timeoutArg] = process.argv.slice(2);
if (url === undefined) {
  console.error('缺少服务地址');
  process.exit(1);
}

const timeoutMs = Number(timeoutArg ?? 60_000);
const deadline = Date.now() + timeoutMs;
let lastProbe = '尚未收到响应';

while (Date.now() < deadline) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
    if (response.ok) process.exit(0);
    const body = (await response.text()).replace(/\s+/g, ' ').trim().slice(0, 300);
    lastProbe = `HTTP ${response.status}${body === '' ? '' : `：${body}`}`;
  } catch (error) {
    lastProbe = error instanceof Error ? error.message : String(error);
  }
  await Bun.sleep(500);
}

console.error(`服务在 ${timeoutMs}ms 内未就绪：${url}\n最后一次探测：${lastProbe}`);
process.exit(1);
