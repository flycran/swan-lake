import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { generateDesignCode } from '../../lanhu/codegen';
import { loadCodeMetadata } from '../../lanhu/codegen/load';
import { ToolResult, toolWrap } from '../../tool-result';
import type { AppMimeType } from '../../utils/assetOutput';
import { resolveImageTarget } from '../../utils/designTarget';
import { image_id, name, no_cache, project_id, textOutput } from '../../utils/schema';
import generateDesignCodeDescription from './generateDesignCode.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  textOutput,
  format: z
    .enum(['css', 'inline', 'tailwind'])
    .default('css')
    .describe(
      '样式输出格式：css（默认）分开返回 HTML 和 CSS；inline 把样式写入 style 属性；tailwind 返回 Tailwind 工具类 HTML',
    ),
  no_cache,
});

export type generateDesignCodeParams = z.output<typeof inputSchema>;

export function generateDesignCodeTool(server: McpServer) {
  server.registerTool(
    'generateDesignCode',
    {
      description: generateDesignCodeDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, image_id, name, textOutput, format }) => {
      const target = await resolveImageTarget({ project_id, image_id, name });
      const { metadata } = await loadCodeMetadata(project_id, target.imageId);
      const result = generateDesignCode(metadata, { format });

      const outputs: Array<{ content: string; language: string; mimeType: AppMimeType }> = [
        { content: result.html, language: 'html', mimeType: 'text/html' },
      ];
      if (result.css) {
        outputs.push({ content: result.css, language: 'css', mimeType: 'text/css' });
      }

      for (const output of outputs) {
        if (textOutput === 'file') {
          await ToolResult.file(new TextEncoder().encode(output.content), output.mimeType, true);
        } else if (textOutput === 'resource') {
          ToolResult.resource(new TextEncoder().encode(output.content), output.mimeType);
        } else {
          ToolResult.code(output.content, output.language);
        }
      }
    }),
  );
}
