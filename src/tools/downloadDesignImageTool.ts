import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { downloadDesignImage } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { FormatContent } from '../utils';
import { imageContent, writeTempAsset } from '../utils/assetOutput';
import { errorMessage, resolveImageTarget } from '../utils/designTarget';
import { image_id, name, output, project_id, scale } from '../utils/schema';

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  scale,
  output,
});

export type downloadDesignImageParams = z.output<typeof inputSchema>;

export function downloadDesignImageTool(server: McpServer) {
  server.registerTool(
    'downloadDesignImage',
    {
      description:
        '下载设计图（整张画板原图）。默认返回 2x PNG；scale=1 返回重采样后的一半尺寸。output=path 时保存到系统临时目录并返回本地路径，否则直接返回图片。',
      inputSchema,
    },
    async ({ project_id, image_id, name, scale, output }) => {
      try {
        const target = await resolveImageTarget({ project_id, image_id, name });
        const { version } = await loadDesignTree(project_id, target.imageId);
        if (!version.url) throw new Error('画板缺少原图 URL');

        const asset = await downloadDesignImage(version.url, scale);
        if (output === 'path') {
          const filePath = await writeTempAsset(`board-${target.imageId}-${scale}x.png`, asset);
          return FormatContent.text(filePath);
        }
        return { content: [imageContent(asset)] };
      } catch (error) {
        return FormatContent.text(errorMessage(error));
      }
    },
  );
}
