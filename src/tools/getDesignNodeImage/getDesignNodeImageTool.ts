import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { cropLayersBatch } from '../../lanhu/asset/crop';
import { downloadDesignImage } from '../../lanhu/asset/download';
import { DEFAULT_SCALE } from '../../lanhu/asset/resample';
import { loadDesignTree } from '../../lanhu/design/load';
import { ToolError, ToolResult, toolWrap } from '../../tool-result';
import { formatLayerFailures } from '../../utils';
import { resolveImageTarget } from '../../utils/designTarget';
import { image_id, lids, name, no_cache, output, project_id, scale } from '../../utils/schema';
import getDesignNodeImageDescription from './getDesignNodeImage.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  lids,
  scale,
  output,
  no_cache,
});

export type getDesignNodeImageParams = z.output<typeof inputSchema>;

export function getDesignNodeImageTool(server: McpServer) {
  server.registerTool(
    'getDesignNodeImage',
    {
      description: getDesignNodeImageDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, image_id, name, lids, scale, output }) => {
      const target = await resolveImageTarget({ project_id, image_id, name });
      const { version, tree } = await loadDesignTree(project_id, target.imageId);
      if (!version.url) throw new Error('画板缺少原图 URL');

      // 从 2x 底图裁剪，再按请求倍率缩放，画质更好
      const base = await downloadDesignImage(
        version.url,
        { designWidth: tree.width },
        DEFAULT_SCALE,
      );
      const { images, failures } = await cropLayersBatch(Buffer.from(base.data), tree, lids, scale);
      // 全部失败时没有可信正文，整体作为异常返回
      if (images.length === 0) throw new ToolError(formatLayerFailures(failures));

      for (const cropped of images) {
        if (output === 'path') {
          const filePath = await ToolResult.file(cropped.data, cropped.mimeType);
          ToolResult.text(`${cropped.lid}: ${filePath}`);
        } else if (output === 'resource') {
          ToolResult.text(cropped.lid);
          ToolResult.resource(cropped.data, cropped.mimeType);
        } else {
          ToolResult.image(cropped.data, cropped.mimeType);
        }
      }
      for (const { lid, reason } of failures) ToolResult.notice(`图层 ${lid} 处理失败：${reason}`);
    }),
  );
}
