import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { loadDesignTree } from '../lanhu/design/load';
import { buildVirtualDOM, serialize } from '../lanhu/render/vdom';
import { FormatContent } from '../utils';
import { errorMessage, resolveImageTarget } from '../utils/designTarget';
import { image_id, name, project_id } from '../utils/schema';

const inputSchema = z.object({
  project_id,
  image_id,
  name,
});

export type getDesignVdomParams = z.output<typeof inputSchema>;

export function getDesignVdomTool(server: McpServer) {
  server.registerTool(
    'getDesignVdom',
    {
      description:
        '获取设计图的虚拟 DOM 渲染结果（HTML，含内联样式）。元素携带 lid 属性标记图层 id，可用于定位图层与切图。',
      inputSchema,
    },
    async ({ project_id, image_id, name }) => {
      try {
        const target = await resolveImageTarget({ project_id, image_id, name });
        const { tree } = await loadDesignTree(project_id, target.imageId);
        const html = serialize(buildVirtualDOM(tree), { inlineStyle: true });
        return FormatContent.text(`\`\`\`html\n${html}\n\`\`\``);
      } catch (error) {
        return FormatContent.text(errorMessage(error));
      }
    },
  );
}
