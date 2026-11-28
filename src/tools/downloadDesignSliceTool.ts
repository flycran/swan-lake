import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { downloadDesignSlice } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { flattenLayerTree } from '../lanhu/design/tree';
import { FormatContent } from '../utils';
import { errorMessage, resolveImageTarget } from '../utils/designTarget';
import { image_id, name, project_id } from '../utils/schema';

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  node_id: z.string().min(1).describe('切图图层 id，取自 getDesignVdom 中带 slice 属性的元素 lid'),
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
      description: '下载切图：PNG 返回图片，SVG 返回源码文本。',
      inputSchema,
    },
    async ({ project_id, image_id, name, node_id, format }) => {
      try {
        const target = await resolveImageTarget({ project_id, image_id, name });
        const { tree } = await loadDesignTree(project_id, target.imageId);

        const node = flattenLayerTree(tree).find((item) => item.id === node_id);
        if (!node) throw new Error(`未找到图层：${node_id}`);
        if (!node.image) throw new Error(`图层不是切图：${node_id}`);

        const asset = await downloadDesignSlice(node.image, format);
        if (asset.mimeType === 'image/svg+xml') {
          return FormatContent.text(
            `\`\`\`svg\n${Buffer.from(asset.data).toString('utf8')}\n\`\`\``,
          );
        }
        return {
          content: [
            {
              type: 'image' as const,
              data: Buffer.from(asset.data).toString('base64'),
              mimeType: asset.mimeType,
            },
          ],
        };
      } catch (error) {
        return FormatContent.text(errorMessage(error));
      }
    },
  );
}
