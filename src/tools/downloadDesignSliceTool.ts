import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { type DownloadedAsset, downloadDesignSlice } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { duplicateLayerReason, indexLayerTree } from '../lanhu/design/tree';
import { ToolResult, toolWrap } from '../tool-result';
import { imageContent, writeTempAsset } from '../utils/assetOutput';
import { errorMessage, resolveImageTarget } from '../utils/designTarget';
import { image_id, lids, name, output, project_id, scale } from '../utils/schema';

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  lids,
  format: z
    .enum(['png', 'svg'])
    .default('png')
    .describe('输出格式；PNG 返回图片，SVG 返回源码文本'),
  scale,
  output,
});

export type downloadDesignSliceParams = z.output<typeof inputSchema>;

export function downloadDesignSliceTool(server: McpServer) {
  server.registerTool(
    'downloadDesignSlice',
    {
      description:
        '下载切图：一次可传多个图层 lid。PNG 默认输出 2x：按该图层标注宽实测源倍率，源不是 2x（1x/3x/4x）时重采样到 2x，与文档 sliceScale 无关；显式 scale 可改目标倍率（scale=1 → 1x）。SVG 是矢量，原样返回且不受 2x 约束。output=path 时保存到系统临时目录并返回本地路径。个别图层失败不影响其他图层，失败项以提示列出。',
      inputSchema,
    },
    toolWrap(async ({ project_id, image_id, name, lids, format, scale, output }) => {
      const target = await resolveImageTarget({ project_id, image_id, name });
      const { tree, document } = await loadDesignTree(project_id, target.imageId);
      const { byId, duplicated } = indexLayerTree(tree);

      const results = await Promise.all(
        lids.map(
          async (
            lid,
          ): Promise<{ lid: string; asset: DownloadedAsset } | { lid: string; reason: string }> => {
            try {
              // 只有被请求的重复 id 才有歧义
              if (duplicated.has(lid)) throw new Error(duplicateLayerReason());
              const node = byId.get(lid);
              if (!node) throw new Error('未找到图层');
              if (!node.image) throw new Error('图层不是切图');
              return {
                lid,
                asset: await downloadDesignSlice(node.image, format, scale, {
                  designWidth: node.width,
                  sliceScale: document.sliceScale,
                }),
              };
            } catch (error) {
              return { lid, reason: errorMessage(error) };
            }
          },
        ),
      );

      for (const result of results) {
        if (!('asset' in result)) {
          ToolResult.notice(`图层 ${result.lid} 处理失败：${result.reason}`);
          continue;
        }
        // 格式来自资源选择结果（pickSliceAsset），不依赖响应头
        const isSvg = result.asset.format === 'svg';
        if (output === 'path') {
          const filePath = await writeTempAsset(
            `slice-${target.imageId}-${result.lid}-${scale}x.${isSvg ? 'svg' : 'png'}`,
            result.asset,
          );
          ToolResult.text(`${result.lid}: ${filePath}`);
        } else if (isSvg) {
          const svg = Buffer.from(result.asset.data).toString('utf8');
          ToolResult.text(`${result.lid}\n\`\`\`svg\n${svg}\n\`\`\``);
        } else {
          ToolResult.image(imageContent(result.asset));
        }
      }
    }),
  );
}
