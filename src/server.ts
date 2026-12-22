import { McpServer } from '@modelcontextprotocol/server';
import packageJson from '../package.json';
import description from './description.md' with { type: 'text' };
import { registerTools } from './tools';

/**
 * 创建 MCP server
 *
 * `serverInfo.name` 默认是 swan-lake；多账户共存时可用 `SWAN_LAKE_SERVER_NAME`
 * 指定不同名称，让 Agent 生成独立的工具命名空间。
 */
export function createServer(): McpServer {
  const server = new McpServer(
    {
      name: process.env.SWAN_LAKE_SERVER_NAME || 'swan-lake',
      version: packageJson.version,
    },
    { instructions: description },
  );

  registerTools(server);
  return server;
}
