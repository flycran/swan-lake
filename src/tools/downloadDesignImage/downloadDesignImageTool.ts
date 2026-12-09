import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { downloadDesignImage } from '../../lanhu/asset/download';
import { loadDesignTree } from '../../lanhu/design/load';
import { ToolResult, toolWrap } from '../../tool-result';
import { imageContent } from '../../utils/assetOutput';
import { resolveImageTarget } from '../../utils/designTarget';
import { board_scale, image_id, name, output, project_id } from '../../utils/schema';
import downloadDesignImageDescription from './downloadDesignImage.md' with { type: 'text' };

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
      description: downloadDesignImageDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, image_id, name, scale, output }) => {
      const target = await resolveImageTarget({ project_id, image_id, name });
      const { version, tree } = await loadDesignTree(project_id, target.imageId);
      if (!version.url) throw new Error('画板缺少原图 URL');

      const asset = await downloadDesignImage(version.url, { designWidth: tree.width }, scale);
      if (output === 'path') {
        await ToolResult.fileOld(`board-${target.imageId}-${scale}x.png`, asset);
        return;
      }
      ToolResult.imageOld(imageContent(asset));
    }),
  );
}
