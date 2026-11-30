import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { downloadDesignImage } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { formatHtml } from '../lanhu/render/format';
import { buildVirtualDOM } from '../lanhu/render/vdom';
import { FormatContent, formatWarnings } from '../utils';
import { errorMessage, resolveImageTarget } from '../utils/designTarget';
import { css_vars, image_id, name, project_id } from '../utils/schema';
import getDesignVdomDescription from './getDesignVdom.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  include_image: z
    .boolean()
    .default(true)
    .describe('是否同时返回设计图底图（默认返回；关闭后只返回 vdom）'),
  css_vars,
});

export type getDesignVdomParams = z.output<typeof inputSchema>;

export function getDesignVdomTool(server: McpServer) {
  server.registerTool(
    'getDesignVdom',
    {
      description: getDesignVdomDescription,
      inputSchema,
    },
    async ({ project_id, image_id, name, include_image, css_vars }) => {
      try {
        const target = await resolveImageTarget({ project_id, image_id, name });
        const { version, tree } = await loadDesignTree(project_id, target.imageId);
        const warnings: string[] = [];
        const root = buildVirtualDOM(tree, {
          cssVars: css_vars,
          onWarning: (message) => warnings.push(message),
        });
        // body 内容即完整虚拟树，cssVars 模式下 body 首位还有 token 样式表
        const html = formatHtml(root.ownerDocument.body);
        const text = {
          type: 'text' as const,
          text: [`\`\`\`html\n${html}\n\`\`\``, formatWarnings(warnings)]
            .filter(Boolean)
            .join('\n\n'),
        };

        if (!include_image || !version.url) return { content: [text] };

        const image = await downloadDesignImage(version.url);
        return {
          content: [
            {
              type: 'image' as const,
              data: Buffer.from(image.data).toString('base64'),
              mimeType: image.mimeType,
            },
            text,
          ],
        };
      } catch (error) {
        return FormatContent.text(errorMessage(error));
      }
    },
  );
}
