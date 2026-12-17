/**
 * Dev 预览服务：
 * - `/` 托管 index.html，client.ts 只负责 DOM 挂载与画布交互；
 * - `/api/preview` 在服务端运行完整渲染管线，返回占位 HTML、画板尺寸与节点数据；
 * - `/cover.png` 提供画板底图；
 * - `/api/update-check` 返回版本更新检查结果。
 */
import { fileURLToPath } from 'node:url';
import figmaJson from '../../../../mocks/figma_json.json';
import { getUpdateCheckResult } from '../../../update-check';
import { convertDesignSource } from '../../design/convert';
import { buildLayerTree, type SketchLayerNode } from '../../design/tree';
import { convertNodeStyle } from '../style';
import { buildVirtualDOM } from '../vdom';
import index from './index.html';
import type { PreviewNode, PreviewPayload } from './model';
import { renderPreviewContainer } from './render';

const COVER_FILE = Bun.file(
  fileURLToPath(new URL('../../../../mocks/FigmaCover.png', import.meta.url)),
);

function buildPreviewPayload(coverUrl: string): PreviewPayload {
  const tree = buildLayerTree(convertDesignSource(figmaJson, 'd2c-figma'));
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

Bun.serve({
  port: 6173,
  // bun dev server：HMR 自动刷新 + 错误 overlay
  development: true,
  routes: {
    '/': index,
    '/api/preview': () => Response.json(buildPreviewPayload('/cover.png')),
    '/cover.png': () =>
      new Response(COVER_FILE, {
        headers: { 'Content-Type': 'image/png' },
      }),
    async '/api/update-check'() {
      return Response.json(await getUpdateCheckResult());
    },
  },
});
console.log('[preview] http://localhost:6173');
