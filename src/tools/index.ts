import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { downloadDesignImageTool } from './downloadDesignImageTool';
import { downloadDesignSliceTool } from './downloadDesignSliceTool';
import { getDesignNodeImageTool } from './getDesignNodeImageTool';
import { getDesignVdomTool } from './getDesignVdomTool';
import { listProjectImagesTool } from './listProjectImagesTool';
import { listProjectSectorsTool } from './listProjectSectorsTool';
import { runDesignRuntimeTool } from './runDesignRuntimeTool';

function pingTool(server: McpServer): void {
  server.registerTool(
    'ping',
    {
      description: '连通性自检，返回 pong',
      inputSchema: z.object({}),
    },
    async () => ({
      content: [{ type: 'text' as const, text: 'pong' }],
    }),
  );
}

/** 汇总注册全部工具，新增工具时在此追加 */
export function registerTools(server: McpServer): void {
  pingTool(server);
  listProjectImagesTool(server);
  listProjectSectorsTool(server);
  getDesignVdomTool(server);
  runDesignRuntimeTool(server);
  downloadDesignImageTool(server);
  downloadDesignSliceTool(server);
  getDesignNodeImageTool(server);
}
