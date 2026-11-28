import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { loadDesignTree } from '../lanhu/design/load';
import { runScript } from '../lanhu/render/runtime';
import { buildVirtualDOM } from '../lanhu/render/vdom';
import { FormatContent } from '../utils';
import { errorMessage, resolveImageTarget } from '../utils/designTarget';
import { formatConsole } from '../utils/formatConsole';
import { image_id, name, project_id } from '../utils/schema';

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  code: z.string().min(1).describe('在画板虚拟 DOM 上执行的 JS 代码'),
});

export type runDesignRuntimeParams = z.output<typeof inputSchema>;

export function runDesignRuntimeTool(server: McpServer) {
  server.registerTool(
    'runDesignRuntime',
    {
      description: `在画板虚拟 DOM 上执行 JS，返回所有 console 输出。

可用 API：
- root：画板根元素；root.querySelector / querySelectorAll 支持标签（view、text）与属性选择器（[lid="图层id"]）
- element.info：图层自身数据（id、name、type、left、top、width、height、image、fills、font 等），只读
- element.layout：相对父级的定位结果 { position, left, top }
- element.style：标准 CSSStyleDeclaration，首次读取时生成样式
- console.log/info/warn/error/debug/table：输出会被收集并返回`,
      inputSchema,
    },
    async ({ project_id, image_id, name, code }) => {
      try {
        const target = await resolveImageTarget({ project_id, image_id, name });
        const { tree } = await loadDesignTree(project_id, target.imageId);
        const result = runScript(buildVirtualDOM(tree), code);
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
