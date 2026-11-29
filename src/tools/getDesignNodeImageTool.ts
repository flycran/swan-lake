import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { cropLayers } from '../lanhu/asset/crop';
import { downloadDesignImage } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { FormatContent } from '../utils';
import { errorMessage, resolveImageTarget } from '../utils/designTarget';
import { image_id, name, project_id } from '../utils/schema';

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  lid: z
    .string()
    .min(1)
    .describe(
      '图层 lid，直接取 getDesignVdom 返回 HTML 中元素的 lid 属性值；任意有尺寸的图层都可截取',
    ),
});

export type getDesignNodeImageParams = z.output<typeof inputSchema>;

export function getDesignNodeImageTool(server: McpServer) {
  server.registerTool(
    'getDesignNodeImage',
    {
      description:
        '按图层 lid 从设计图底图截取该节点的图片，返回 PNG。与 downloadDesignSlice 不同，不要求图层是切图，任意有尺寸的图层都可以截取；lid 直接使用 getDesignVdom 返回 HTML 中元素的 lid 属性值。',
      inputSchema,
    },
    async ({ project_id, image_id, name, lid }) => {
      try {
        const target = await resolveImageTarget({ project_id, image_id, name });
        const { version, tree } = await loadDesignTree(project_id, target.imageId);
        if (!version.url) throw new Error('画板缺少原图 URL');

        const image = await downloadDesignImage(version.url);
        const [cropped] = await cropLayers(Buffer.from(image.data), tree, [lid]);
        if (!cropped) throw new Error(`未能截取图层：${lid}`);

        return {
          content: [
            {
              type: 'image' as const,
              data: cropped.data.toString('base64'),
              mimeType: cropped.mimeType,
            },
          ],
        };
      } catch (error) {
        return FormatContent.text(errorMessage(error));
      }
    },
  );
}
