import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { type DownloadedAsset, downloadDesignSlice } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { duplicateLayerReason, indexLayerTree } from '../lanhu/design/tree';
import { FormatContent, formatLayerFailures } from '../utils';
import { errorMessage, resolveImageTarget } from '../utils/designTarget';
import { image_id, lids, name, project_id } from '../utils/schema';

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  lids,
  format: z
    .enum(['png', 'svg'])
    .default('png')
    .describe('输出格式；PNG 返回图片，SVG 返回源码文本'),
});

export type downloadDesignSliceParams = z.output<typeof inputSchema>;

export function downloadDesignSliceTool(server: McpServer) {
  server.registerTool(
    'downloadDesignSlice',
    {
      description:
        '下载切图：一次可传多个图层 lid；PNG 返回图片，SVG 返回源码文本。个别图层失败不影响其他图层，失败项以文本列出。',
      inputSchema,
    },
    async ({ project_id, image_id, name, lids, format }) => {
      try {
        const target = await resolveImageTarget({ project_id, image_id, name });
        const { tree } = await loadDesignTree(project_id, target.imageId);
        const { byId, duplicated } = indexLayerTree(tree);

        const results = await Promise.all(
          lids.map(
            async (
              lid,
            ): Promise<
              { lid: string; asset: DownloadedAsset } | { lid: string; reason: string }
            > => {
              try {
                // 只有被请求的重复 id 才有歧义
                if (duplicated.has(lid)) throw new Error(duplicateLayerReason());
                const node = byId.get(lid);
                if (!node) throw new Error('未找到图层');
                if (!node.image) throw new Error('图层不是切图');
                return { lid, asset: await downloadDesignSlice(node.image, format) };
              } catch (error) {
                return { lid, reason: errorMessage(error) };
              }
            },
          ),
        );

        const content: Array<
          { type: 'image'; data: string; mimeType: string } | { type: 'text'; text: string }
        > = [];
        const failures: Array<{ lid: string; reason: string }> = [];

        for (const result of results) {
          if (!('asset' in result)) {
            failures.push({ lid: result.lid, reason: result.reason });
            continue;
          }
          if (result.asset.mimeType === 'image/svg+xml') {
            const svg = Buffer.from(result.asset.data).toString('utf8');
            content.push({
              type: 'text',
              text: `${result.lid}\n\`\`\`svg\n${svg}\n\`\`\``,
            });
          } else {
            content.push({
              type: 'image',
              data: Buffer.from(result.asset.data).toString('base64'),
              mimeType: result.asset.mimeType,
            });
          }
        }

        if (failures.length > 0) {
          content.push({ type: 'text', text: formatLayerFailures(failures) });
        }
        return { content };
      } catch (error) {
        return FormatContent.text(errorMessage(error));
      }
    },
  );
}
