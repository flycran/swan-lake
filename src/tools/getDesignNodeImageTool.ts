import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { cropLayersBatch } from '../lanhu/asset/crop';
import { downloadDesignImage } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { ToolError, ToolResult, toolWrap } from '../tool-result';
import { formatLayerFailures } from '../utils';
import { imageContent, writeTempAsset } from '../utils/assetOutput';
import { resolveImageTarget } from '../utils/designTarget';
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
        '按图层 lid 从设计图底图截取节点图片，一次可传多个 lid，按输入顺序返回 PNG；默认 2x，scale=1 重采样为一半尺寸。output=path 时保存到系统临时目录并返回本地路径。个别图层失败不影响其他图层，失败项以提示列出。与 downloadDesignSlice 不同，不要求图层是切图，任意有尺寸的图层都可以截取；lid 直接使用 getDesignVdom 返回 HTML 中元素的 lid 属性值。',
      inputSchema,
    },
    toolWrap(async ({ project_id, image_id, name, lids, scale, output }) => {
      const target = await resolveImageTarget({ project_id, image_id, name });
      const { version, tree, document } = await loadDesignTree(project_id, target.imageId);
      if (!version.url) throw new Error('画板缺少原图 URL');

      const base = await downloadDesignImage(version.url, undefined, {
        designWidth: tree.width,
        sliceScale: document.sliceScale,
      });
      const { images, failures } = await cropLayersBatch(Buffer.from(base.data), tree, lids, scale);
      // 全部失败时没有可信正文，整体作为异常返回
      if (images.length === 0) throw new ToolError(formatLayerFailures(failures));

      for (const cropped of images) {
        if (output === 'path') {
          const filePath = await writeTempAsset(
            `node-${target.imageId}-${cropped.lid}-${scale}x.png`,
            cropped,
          );
          ToolResult.text(`${cropped.lid}: ${filePath}`);
        } else {
          ToolResult.image(imageContent(cropped));
        }
      }
      for (const { lid, reason } of failures) ToolResult.notice(`图层 ${lid} 处理失败：${reason}`);
    }),
  );
}
