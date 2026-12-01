import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { loadDesignTree } from '../lanhu/design/load';
import { runScript } from '../lanhu/render/runtime';
import { buildVirtualDOM } from '../lanhu/render/vdom';
import { ToolResult, toolWrap } from '../tool-result';
import { resolveImageTarget } from '../utils/designTarget';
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
    toolWrap(async ({ project_id, image_id, name, code, css_vars }) => {
      const target = await resolveImageTarget({ project_id, image_id, name });
      const { tree } = await loadDesignTree(project_id, target.imageId);
      const result = runScript(
        buildVirtualDOM(tree, {
          cssVars: css_vars,
          onWarning: (message) => ToolResult.notice(message),
        }),
        code,
      );
      if (result.error) ToolResult.notice(`执行错误：${result.error}`);
      return formatConsole(result.calls) || '(无输出)';
    }),
  );
}
