import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { downloadDesignImage } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { ToolResult, toolWrap } from '../tool-result';
import { imageContent } from '../utils/assetOutput';
import { resolveImageTarget } from '../utils/designTarget';
import { board_scale, image_id, name, output, project_id } from '../utils/schema';

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  scale: board_scale,
  output,
});

export type downloadDesignImageParams = z.output<typeof inputSchema>;

export function downloadDesignImageTool(server: McpServer) {
  server.registerTool(
    'downloadDesignImage',
    {
      description:
        '下载设计图（整张画板原图）。默认输出 1x PNG：像素与画板设计坐标 1:1，便于看图与按坐标定位；显式 scale 可改目标倍率（scale=2 → 2x）。output=path 时保存到系统临时目录并返回本地路径，否则直接返回图片。',
      inputSchema,
    },
    toolWrap(async ({ project_id, image_id, name, scale, output }) => {
      const target = await resolveImageTarget({ project_id, image_id, name });
      const { version, tree } = await loadDesignTree(project_id, target.imageId);
      if (!version.url) throw new Error('画板缺少原图 URL');

      const asset = await downloadDesignImage(version.url, { designWidth: tree.width }, scale);
      if (output === 'path') {
        await ToolResult.file(`board-${target.imageId}-${scale}x.png`, asset);
        return;
      }
      ToolResult.image(imageContent(asset));
    }),
  );
}
