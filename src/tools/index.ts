import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { listProjectImagesTool } from './listProjectImagesTool';
import { listProjectSectorsTool } from './listProjectSectorsTool';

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
}
