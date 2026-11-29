import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { downloadDesignImage } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { buildVirtualDOM, serialize } from '../lanhu/render/vdom';
import { FormatContent } from '../utils';
import { errorMessage, resolveImageTarget } from '../utils/designTarget';
import { css_vars, image_id, name, project_id } from '../utils/schema';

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
      description:
        '获取设计图的底图与虚拟 DOM。默认同时返回底图（image）和 vdom（HTML）：先依据底图理解视觉，再用 vdom 定位结构与样式，不要只凭 vdom 直接开始实现。传 include_image=false 可只返回 vdom。传 css_vars=true 会递归收集设计中的 token，把 <style>:root{--token: 值}</style> 挂到文档上并随 vdom 输出，同时把元素样式中的 token 绑定值写成 var(--token)。元素携带 lid 属性标记图层 id；切图元素额外携带 slice 属性，值为可用格式（如 png、svg），可直接用 downloadDesignSlice 取图。',
      inputSchema,
    },
    async ({ project_id, image_id, name, include_image, css_vars }) => {
      try {
        const target = await resolveImageTarget({ project_id, image_id, name });
        const { version, tree } = await loadDesignTree(project_id, target.imageId);
        const html = serialize(buildVirtualDOM(tree, { cssVars: css_vars }), { inlineStyle: true });
        const text = {
          type: 'text' as const,
          text: `\`\`\`html\n${html}\n\`\`\``,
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
