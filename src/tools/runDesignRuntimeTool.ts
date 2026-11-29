import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { loadDesignTree } from '../lanhu/design/load';
import { runScript } from '../lanhu/render/runtime';
import { buildVirtualDOM } from '../lanhu/render/vdom';
import { FormatContent } from '../utils';
import { errorMessage, resolveImageTarget } from '../utils/designTarget';
import { formatConsole } from '../utils/formatConsole';
import { css_vars, image_id, name, project_id } from '../utils/schema';
import runDesignRuntimeDescription from './runDesignRuntime.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  code: z.string().min(1).describe('在画板虚拟 DOM 上执行的 JS 代码'),
  css_vars,
});

export type runDesignRuntimeParams = z.output<typeof inputSchema>;

export function runDesignRuntimeTool(server: McpServer) {
  server.registerTool(
    'runDesignRuntime',
    {
      description: runDesignRuntimeDescription,
      inputSchema,
    },
    async ({ project_id, image_id, name, code, css_vars }) => {
      try {
        const target = await resolveImageTarget({ project_id, image_id, name });
        const { tree } = await loadDesignTree(project_id, target.imageId);
        const result = runScript(buildVirtualDOM(tree, { cssVars: css_vars }), code);
        const output = formatConsole(result.calls);
        const text = result.error
          ? [output, `执行错误：${result.error}`].filter(Boolean).join('\n\n')
          : output;
        return FormatContent.text(text || '(无输出)');
      } catch (error) {
        return FormatContent.text(errorMessage(error));
      }
    },
  );
}
