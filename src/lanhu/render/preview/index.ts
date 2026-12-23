/**
 * Dev 预览服务：
 * - `/` 托管 React 预览页；
 * - `/api/preview?project_id=&image_id=` 在服务端运行完整渲染管线，返回占位 HTML、画板尺寸与节点数据；
 * - 图片代理与目录来自公共预览路由。
 */
import { loadDesignTree } from '../../design/load';
import type { SketchLayerNode } from '../../design/tree';
import { imageProxyUrl } from '../../preview/imageUrl';
import { previewRoutes } from '../../preview/server';
import { convertNodeStyle } from '../style';
import { buildVirtualDOM } from '../vdom';
import index from './index.html';
import type { PreviewNode, PreviewPayload } from './model';
import { renderPreviewContainer } from './render';

function buildPreviewPayload(tree: SketchLayerNode, coverUrl: string): PreviewPayload {
  const root = buildVirtualDOM(tree).artboardElement;
  const nodes: PreviewNode[] = [];
  const collect = (node: SketchLayerNode): void => {
    if (node.id !== undefined) {
      const { style, unrepresented, textRuns } = convertNodeStyle(node);
      nodes.push({
        id: node.id,
        name: node.name,
        type: node.type,
        left: node.left,
        top: node.top,
        width: node.width,
        height: node.height,
        style,
        unrepresented,
        textRuns,
      });
    }
    for (const child of node.children) collect(child);
  };
  collect(tree);

  return {
    html: renderPreviewContainer(root, coverUrl),
    width: root.info.width ?? 0,
    height: root.info.height ?? 0,
    nodes,
  };
}

const server = Bun.serve({
  port: 5181,
  development: true,
  routes: {
    '/': index,
    async '/api/preview'(request) {
      try {
        const url = new URL(request.url);
        const projectId = url.searchParams.get('project_id')?.trim();
        const imageId = url.searchParams.get('image_id')?.trim();
        if (!projectId) return Response.json({ message: '缺少 project_id' }, { status: 400 });
        if (!imageId) return Response.json({ message: '缺少 image_id' }, { status: 400 });

        const { tree, version } = await loadDesignTree(projectId, imageId);
        if (!version.url) throw new Error('画板缺少原图 URL');

        const coverUrl = imageProxyUrl(version.url);
        return Response.json(buildPreviewPayload(tree, coverUrl));
      } catch (error) {
        console.error('[render preview]', error);
        return Response.json({ message: '预览生成失败，详情见服务端日志' }, { status: 500 });
      }
    },
    ...previewRoutes,
  },
});
console.log(`[render preview] http://localhost:${server.port}`);
