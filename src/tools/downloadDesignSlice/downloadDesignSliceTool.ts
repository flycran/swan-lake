import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import type { AssetFormat, DownloadedAsset } from '../../lanhu/asset/download';
import { downloadDesignSlice } from '../../lanhu/asset/download';
import { loadDesignTree } from '../../lanhu/design/load';
import type { SketchImage } from '../../lanhu/design/model';
import {
  duplicateLayerReason,
  flattenLayerTree,
  indexLayerTree,
  type SketchLayerNode,
} from '../../lanhu/design/tree';
import { ToolResult, toolWrap } from '../../tool-result';
import { errorMessage, resolveImageTarget } from '../../utils/designTarget';
import { image_id, lids, name, no_cache, output, project_id, scale } from '../../utils/schema';
import downloadDesignSliceDescription from './downloadDesignSlice.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  lids: lids
    .optional()
    .describe(
      '图层 lid 列表，取自 getDesignVdom 返回 HTML 中元素的 lid 属性值；省略时导出整张画板的全部切图',
    ),
  format: z
    .enum(['png', 'svg', 'auto'])
    .default('png')
    .describe('输出格式；PNG 返回图片，SVG 返回源码文本；auto 有 SVG 资源时导出 SVG，否则导出 PNG'),
  scale,
  output,
  no_cache,
});

export type downloadDesignSliceParams = z.output<typeof inputSchema>;

type SliceRequest =
  | { lid: string; node: SketchLayerNode; image: SketchImage }
  | { lid: string; reason: string };

type SliceResult = { lid: string; asset: DownloadedAsset } | { lid: string; reason: string };

/** 按请求的 lids 在树中定位切图；只有被请求的重复 id 才有歧义 */
function sliceRequestsByLid(tree: SketchLayerNode, lids: string[]): SliceRequest[] {
  const { byId, duplicated } = indexLayerTree(tree);
  return lids.map((lid) => {
    if (duplicated.has(lid)) return { lid, reason: duplicateLayerReason() };
    const node = byId.get(lid);
    if (!node) return { lid, reason: '未找到图层' };
    if (!node.image) return { lid, reason: '图层不是切图' };
    return { lid, node, image: node.image };
  });
}

/** 整张画板的全部切图：按树顺序枚举带 image 的节点，重复 lid 照常导出 */
function allSliceRequests(tree: SketchLayerNode): SliceRequest[] {
  return flattenLayerTree(tree).flatMap((node) =>
    node.image ? [{ lid: node.id ?? '', node, image: node.image }] : [],
  );
}

function resolveSliceFormat(image: SketchImage, format: AssetFormat | 'auto'): AssetFormat {
  if (format !== 'auto') return format;
  return image.svgUrl ? 'svg' : 'png';
}

export function downloadDesignSliceTool(server: McpServer) {
  server.registerTool(
    'downloadDesignSlice',
    {
      description: downloadDesignSliceDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, image_id, name, lids, format, scale, output }) => {
      const target = await resolveImageTarget({ project_id, image_id, name });
      const { tree } = await loadDesignTree(project_id, target.imageId);
      const requests = lids ? sliceRequestsByLid(tree, lids) : allSliceRequests(tree);

      const results = await Promise.all(
        requests.map(async (request): Promise<SliceResult> => {
          if ('reason' in request) return request;
          try {
            return {
              lid: request.lid,
              asset: await downloadDesignSlice(
                request.image,
                resolveSliceFormat(request.image, format),
                { designWidth: request.node.width },
                scale,
              ),
            };
          } catch (error) {
            return { lid: request.lid, reason: errorMessage(error) };
          }
        }),
      );

      for (const result of results) {
        if (!('asset' in result)) {
          ToolResult.notice(`图层 ${result.lid} 处理失败：${result.reason}`);
          continue;
        }
        const isSvg = result.asset.format === 'svg';
        if (output === 'path') {
          const filePath = await ToolResult.file(result.asset.data, result.asset.mimeType);
          ToolResult.text(`${result.lid}: ${filePath}`);
        } else if (output === 'resource') {
          ToolResult.text(result.lid);
          ToolResult.resource(result.asset.data, result.asset.mimeType);
        } else if (isSvg) {
          const svg = Buffer.from(result.asset.data).toString('utf8');
          ToolResult.text(result.lid);
          ToolResult.code(svg, 'svg');
        } else {
          ToolResult.image(result.asset.data, result.asset.mimeType);
        }
      }
    }),
  );
}
