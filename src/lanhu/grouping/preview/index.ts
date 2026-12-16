/**
 * 分组算法可视化 dev server。
 *
 * - `/` 由 Bun dev server 托管 index.html，client.tsx 及其依赖（包括
 *   ../group.ts）都在浏览器端打包，改算法会自动 HMR。
 * - `/api/image` 是内置图片代理：蓝湖封面图有防盗链，这里补 Referer 后转发，
 */
import index from './index.html';

const PORT = Number(process.env.PORT ?? 6174);
const REFERER = 'https://lanhuapp.com/web/';
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function isAllowedImageHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'lanhuapp.com' || host.endsWith('.lanhuapp.com') || host.endsWith('.aliyuncs.com')
  );
}

async function handleImage(request: Request): Promise<Response> {
  const target = new URL(request.url).searchParams.get('url');
  if (!target) return new Response('缺少 url 参数', { status: 400 });

  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return new Response('url 不合法', { status: 400 });
  }

  if (!/^https?:$/.test(url.protocol) || !isAllowedImageHost(url.hostname)) {
    return new Response('只允许代理蓝湖图片域名', { status: 403 });
  }

  try {
    const upstream = await fetch(url, {
      headers: {
        Referer: REFERER,
        'User-Agent': USER_AGENT,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(20_000),
    });

    if (!upstream.ok) {
      return new Response(`上游返回 ${upstream.status}`, { status: 502 });
    }

    const contentType = upstream.headers.get('content-type') ?? guessContentType(url);
    const body = await upstream.arrayBuffer();
    return new Response(body, {
      headers: {
        'content-type': contentType,
        'cache-control': 'public, max-age=3600',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return new Response(`图片代理失败：${message}`, { status: 502 });
  }
}

function guessContentType(url: URL): string {
  const path = url.pathname.toLowerCase();
  if (path.endsWith('.jpg') || path.endsWith('.jpeg')) return 'image/jpeg';
  if (path.endsWith('.webp')) return 'image/webp';
  if (path.endsWith('.gif')) return 'image/gif';
  if (path.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

const server = Bun.serve({
  port: PORT,
  development: true,
  routes: {
    '/': index,
    '/api/image': handleImage,
  },
});

console.log(`[group-preview] http://127.0.0.1:${server.port}`);
