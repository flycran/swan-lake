/**
 * Codegen 开发预览服务。
 *
 * - `/` 由 Bun dev server 托管 React 预览页；
 * - `/api/code` 返回目标画板的尺寸与底图地址；
 * - `/artboard` 返回 codegen 生成的固定尺寸 HTML；
 * - 图片代理、目录与版本检查来自公共预览路由。
 */
import { imageProxyUrl } from '../../preview/imageUrl';
import { previewRoutes } from '../../preview/server';
import { generateDesignCode } from '../engine';
import { loadCodeMetadata } from '../load';
import index from './index.html';
import { compileTailwindCss } from './tailwind';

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
    /src="(https?:\/\/[^"]+)"/g,
    (_, url: string) => `src="${imageProxyUrl(url)}"`,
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

/** 解析画板目标；project_id 与 image_id 都必填 */
function readTarget(request: Request): { projectId: string; imageId: string } | Response {
  const url = new URL(request.url);
  const projectId = url.searchParams.get('project_id')?.trim();
  const imageId = url.searchParams.get('image_id')?.trim();
  if (!projectId) return errorResponse('缺少 project_id');
  if (!imageId) return errorResponse('缺少 image_id');
  return { projectId, imageId };
}

const server = Bun.serve({
  port: 5183,
  development: true,
  routes: {
    '/': index,
    async '/api/code'(request) {
      try {
        const target = readTarget(request);
        if (target instanceof Response) return target;

        const { image, metadata } = await loadCodeMetadata(target.projectId, target.imageId);
        return json({
          width: metadata.rowDims.width ?? image.width ?? 0,
          height: metadata.rowDims.height ?? image.height ?? 0,
          versionId: image.latest_version,
          imageUrl: image?.versions?.[0]?.url,
          projectId: target.projectId,
          imageId: target.imageId,
        });
      } catch (error) {
        console.error('[codegen preview]', error);
        return errorResponse('生成失败，详情见服务端日志', 500);
      }
    },
    async '/artboard'(request) {
      try {
        const target = readTarget(request);
        if (target instanceof Response) return target;

        const rawFormat = new URL(request.url).searchParams.get('format');
        const format = rawFormat === 'inline' || rawFormat === 'tailwind' ? rawFormat : 'css';

        const { metadata } = await loadCodeMetadata(target.projectId, target.imageId);
        const { html, css } = generateDesignCode(metadata, { format });
        const artboard = proxyArtboardImages(html);
        const styleCss = format === 'tailwind' ? await compileTailwindCss(artboard) : (css ?? '');
        return new Response(artboardHtml(artboard, styleCss), {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      } catch (error) {
        console.error('[codegen preview]', error);
        return new Response('生成失败，详情见服务端日志', {
          status: 500,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    },
    ...previewRoutes,
  },
});

console.log(`[codegen preview] http://localhost:${server.port}`);
