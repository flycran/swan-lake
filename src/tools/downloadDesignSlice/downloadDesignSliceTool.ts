import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { type DownloadedAsset, downloadDesignSlice } from '../../lanhu/asset/download';
import { loadDesignTree } from '../../lanhu/design/load';
import { duplicateLayerReason, indexLayerTree } from '../../lanhu/design/tree';
import { ToolResult, toolWrap } from '../../tool-result';
import { imageContent } from '../../utils/assetOutput';
import { errorMessage, resolveImageTarget } from '../../utils/designTarget';
import { image_id, lids, name, output, project_id, scale } from '../../utils/schema';
import downloadDesignSliceDescription from './downloadDesignSlice.md' with { type: 'text' };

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
      description: downloadDesignSliceDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, image_id, name, lids, format, scale, output }) => {
      const target = await resolveImageTarget({ project_id, image_id, name });
      const { tree } = await loadDesignTree(project_id, target.imageId);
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
                asset: await downloadDesignSlice(
                  node.image,
                  format,
                  { designWidth: node.width },
                  scale,
                ),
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
        const isSvg = result.asset.format === 'svg';
        if (output === 'path') {
          await ToolResult.fileOld(
            `slice-${target.imageId}-${result.lid}-${scale}x.${isSvg ? 'svg' : 'png'}`,
            result.asset,
            result.lid,
          );
        } else if (isSvg) {
          const svg = Buffer.from(result.asset.data).toString('utf8');
          ToolResult.text(`${result.lid}\n\`\`\`svg\n${svg}\n\`\`\``);
        } else {
          ToolResult.imageOld(imageContent(result.asset));
        }
      }
    }),
  );
}
