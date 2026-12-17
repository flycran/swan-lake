/**
 * Codegen 开发预览服务：
 * - 浏览器只输入 image id，project id 从 CONTRACT_CHECK_PROJECT_ID 读取；
 * - 服务端拉取最新 metadata 并生成结构/CSS；
 * - 图片统一走同源代理，避免直连 OSS；
 * - 画板 HTML 在固定尺寸 iframe 中渲染。
 */
import { getDesignImageInfo, storeSchemaRevise } from '../../../api';
import { fetchCodeMetadata } from '../../api/fetch';
import { generateDesignCode } from '../engine';
import index from './index.html';

const projectId = process.env.CONTRACT_CHECK_PROJECT_ID;
const port = Number(process.env.CODEGEN_PREVIEW_PORT ?? 6273);

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function errorResponse(message: string, status = 400): Response {
  return json({ message }, status);
}

/** 重写生成 HTML 里的图片 URL，让 iframe 只请求同源代理 */
function proxyArtboardImages(html: string): string {
  return html.replace(
    /src="(https:\/\/[^"]+)"/g,
    (_, url: string) => `src="/api/image?url=${encodeURIComponent(url)}"`,
  );
}

async function loadCodeMetadata(imageId: string) {
  if (!projectId) throw new Error('缺少 CONTRACT_CHECK_PROJECT_ID');

  const imageResponse = await getDesignImageInfo({
    query: { project_id: projectId, image_id: imageId },
  });
  const imageBody = imageResponse.data;
  if (imageResponse.error) throw new Error(String(imageResponse.error));
  if (imageBody?.code !== '00000') throw new Error(imageBody?.msg ?? '获取 image 元数据失败');

  const image = imageBody.result;
  const versionId = image?.latest_version;
  if (!versionId) throw new Error('image 缺少 latest_version');

  const reviseResponse = await storeSchemaRevise({ query: { version_id: versionId } });
  const reviseBody = reviseResponse.data;
  if (reviseResponse.error) throw new Error(String(reviseResponse.error));
  if (reviseBody?.code !== '00000') throw new Error(reviseBody?.msg ?? '获取 code schema 失败');

  const resourceUrl = reviseBody.data?.data_resource_url;
  if (!resourceUrl) throw new Error('code schema 缺少 data_resource_url');

  const metadataResponse = await fetchCodeMetadata(resourceUrl);
  if (metadataResponse.error || !metadataResponse.data) {
    throw new Error(`获取 code metadata 失败：${String(metadataResponse.error)}`);
  }

  return { image, metadata: metadataResponse.data };
}

function artboardHtml(html: string, css: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <style>
    html, body { margin: 0; overflow: hidden; }
${css}
  </style>
</head>
<body>
${html}
</body>
</html>
`;
}

function isProxyableUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'lanhuapp.com' ||
        url.hostname.endsWith('.lanhuapp.com') ||
        url.hostname.endsWith('.lanhu.com'))
    );
  } catch {
    return false;
  }
}

const server = Bun.serve({
  port,
  development: true,
  routes: {
    '/': index,
    async '/api/code'(request) {
      try {
        const imageId = new URL(request.url).searchParams.get('image_id')?.trim();
        if (!imageId) return errorResponse('缺少 image_id');

        const { image, metadata } = await loadCodeMetadata(imageId);
        const code = generateDesignCode(metadata, { format: 'css' });
        return json({
          width: metadata.rowDims.width ?? image.width ?? 0,
          height: metadata.rowDims.height ?? image.height ?? 0,
          versionId: image.latest_version,
          imageUrl: image?.versions?.[0]?.url,
          imageId,
        });
      } catch (error) {
        console.error('[codegen preview]', error);
        return errorResponse(error instanceof Error ? error.message : String(error), 500);
      }
    },
    async '/artboard'(request) {
      try {
        const imageId = new URL(request.url).searchParams.get('image_id')?.trim();
        if (!imageId) return errorResponse('缺少 image_id');

        const { metadata } = await loadCodeMetadata(imageId);
        const { html, css } = generateDesignCode(metadata, { format: 'css' });
        return new Response(artboardHtml(proxyArtboardImages(html), css ?? ''), {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      } catch (error) {
        console.error('[codegen preview]', error);
        return new Response(error instanceof Error ? error.message : String(error), {
          status: 500,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    },
    async '/api/image'(request) {
      const value = new URL(request.url).searchParams.get('url');
      if (!value || !isProxyableUrl(value)) return errorResponse('不支持的图片地址');

      try {
        const upstream = await fetch(value, {
          headers: {
            Referer: 'https://lanhuapp.com/web/',
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
          },
        });
        if (!upstream.ok) return errorResponse(`图片加载失败：${upstream.status}`, upstream.status);

        return new Response(upstream.body, {
          headers: {
            'Content-Type': upstream.headers.get('Content-Type') ?? 'application/octet-stream',
            'Cache-Control': 'public, max-age=86400',
          },
        });
      } catch (error) {
        return errorResponse(error instanceof Error ? error.message : String(error), 502);
      }
    },
  },
});

console.log(`[codegen preview] http://localhost:${server.port}`);
