import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { downloadDesignImage } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { FormatContent } from '../utils';
import { errorMessage, resolveImageTarget } from '../utils/designTarget';
import { image_id, name, project_id } from '../utils/schema';

const inputSchema = z.object({
  project_id,
  image_id,
  name,
});

export type downloadDesignImageParams = z.output<typeof inputSchema>;

export function downloadDesignImageTool(server: McpServer) {
  server.registerTool(
    'downloadDesignImage',
    {
      description: '下载设计图（整张画板原图），返回 PNG 图片。',
      inputSchema,
    },
    async ({ project_id, image_id, name }) => {
      try {
        const target = await resolveImageTarget({ project_id, image_id, name });
        const { version } = await loadDesignTree(project_id, target.imageId);
        if (!version.url) throw new Error('画板缺少原图 URL');

        const asset = await downloadDesignImage(version.url);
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
