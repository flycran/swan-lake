/**
 * 预览页图片代理：蓝湖图有防盗链，统一补 Referer 后转发。
 */
const REFERER = 'https://lanhuapp.com/web/';
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function isAllowedImageHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'lanhuapp.com' || host.endsWith('.lanhuapp.com') || host.endsWith('.aliyuncs.com')
  );
}

export async function handleImage(request: Request): Promise<Response> {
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
      console.error(`[preview image] 上游返回 ${upstream.status}：${url.toString()}`);
      return new Response('图片代理失败，详情见服务端日志', { status: 502 });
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
    console.error('[preview image]', error);
    return new Response('图片代理失败，详情见服务端日志', { status: 502 });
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
