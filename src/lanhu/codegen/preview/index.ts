/**
 * Codegen 开发预览服务。
 *
 * - `/` 由 Bun dev server 托管 React 预览页；
 * - `/api/image` 复用项目内已有图片代理；
 * - `/artboard` 返回 codegen 生成的固定尺寸 HTML。
 */
import { handleImage } from '../../preview/image-proxy';
import { generateDesignCode } from '../engine';
import { loadCodeMetadata } from '../load';
import index from './index.html';
import { compileTailwindCss } from './tailwind';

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

function proxyArtboardImages(html: string): string {
  return html.replace(
    /src="(https:\/\/[^"]+)"/g,
    (_, url: string) => `src="/api/image?url=${encodeURIComponent(url)}"`,
  );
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

const server = Bun.serve({
  port,
  development: true,
  routes: {
    '/': index,
    async '/api/code'(request) {
      try {
        if (!projectId) return errorResponse('缺少 CONTRACT_CHECK_PROJECT_ID');
        const imageId = new URL(request.url).searchParams.get('image_id')?.trim();
        if (!imageId) return errorResponse('缺少 image_id');

        const { image, metadata } = await loadCodeMetadata(projectId, imageId);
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
        if (!projectId) return errorResponse('缺少 CONTRACT_CHECK_PROJECT_ID');
        const url = new URL(request.url);
        const imageId = url.searchParams.get('image_id')?.trim();
        if (!imageId) return errorResponse('缺少 image_id');
        const rawFormat = url.searchParams.get('format');
        const format = rawFormat === 'inline' || rawFormat === 'tailwind' ? rawFormat : 'css';

        const { metadata } = await loadCodeMetadata(projectId, imageId);
        const { html, css } = generateDesignCode(metadata, { format });
        const artboard = proxyArtboardImages(html);
        const styleCss = format === 'tailwind' ? await compileTailwindCss(artboard) : (css ?? '');
        return new Response(artboardHtml(artboard, styleCss), {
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
    '/api/image': handleImage,
  },
});

console.log(`[codegen preview] http://localhost:${server.port}`);
