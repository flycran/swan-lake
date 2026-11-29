import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { cropLayersBatch } from '../lanhu/asset/crop';
import { downloadDesignImage } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { FormatContent, formatLayerFailures } from '../utils';
import { imageContent, writeTempAsset } from '../utils/assetOutput';
import { errorMessage, resolveImageTarget } from '../utils/designTarget';
import { image_id, lids, name, output, project_id, scale } from '../utils/schema';

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  lids,
  scale,
  output,
});

export type getDesignNodeImageParams = z.output<typeof inputSchema>;

export function getDesignNodeImageTool(server: McpServer) {
  server.registerTool(
    'getDesignNodeImage',
    {
      description:
        '按图层 lid 从设计图底图截取节点图片，一次可传多个 lid，按输入顺序返回 PNG；默认 2x，scale=1 重采样为一半尺寸。output=path 时保存到系统临时目录并返回本地路径。个别图层失败不影响其他图层，失败项以文本列出。与 downloadDesignSlice 不同，不要求图层是切图，任意有尺寸的图层都可以截取；lid 直接使用 getDesignVdom 返回 HTML 中元素的 lid 属性值。',
      inputSchema,
    },
    async ({ project_id, image_id, name, lids, scale, output }) => {
      try {
        const target = await resolveImageTarget({ project_id, image_id, name });
        const { version, tree } = await loadDesignTree(project_id, target.imageId);
        if (!version.url) throw new Error('画板缺少原图 URL');

        const image = await downloadDesignImage(version.url);
        const { images, failures } = await cropLayersBatch(
          Buffer.from(image.data),
          tree,
          lids,
          scale,
        );

        if (images.length === 0) {
          return FormatContent.text(formatLayerFailures(failures));
        }

        const content: Array<
          { type: 'image'; data: string; mimeType: string } | { type: 'text'; text: string }
        > = [];
        for (const cropped of images) {
          if (output === 'path') {
            const filePath = await writeTempAsset(
              `node-${target.imageId}-${cropped.lid}-${scale}x.png`,
              cropped,
            );
            content.push({ type: 'text', text: `${cropped.lid}: ${filePath}` });
          } else {
            content.push(imageContent(cropped));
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
