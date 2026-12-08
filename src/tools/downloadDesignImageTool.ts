import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { downloadDesignImage } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { ToolResult, toolWrap } from '../tool-result';
import { imageContent, writeTempAsset } from '../utils/assetOutput';
import { resolveImageTarget } from '../utils/designTarget';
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
        '下载设计图（整张画板原图）。默认输出 2x PNG：按画板标注宽实测源倍率，源不是 2x（1x/3x/4x）时重采样到 2x，与文档 sliceScale 无关；显式 scale 可改目标倍率（scale=1 → 1x）。output=path 时保存到系统临时目录并返回本地路径，否则直接返回图片。',
      inputSchema,
    },
    toolWrap(async ({ project_id, image_id, name, scale, output }) => {
      const target = await resolveImageTarget({ project_id, image_id, name });
      const { version, tree, document } = await loadDesignTree(project_id, target.imageId);
      if (!version.url) throw new Error('画板缺少原图 URL');

      const asset = await downloadDesignImage(version.url, scale, {
        designWidth: tree.width,
        sliceScale: document.sliceScale,
      });
      if (output === 'path')
        return await writeTempAsset(`board-${target.imageId}-${scale}x.png`, asset);
      ToolResult.image(imageContent(asset));
    }),
  );
}
