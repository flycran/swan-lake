import { McpServer } from '@modelcontextprotocol/server';
import packageJson from '../package.json';
import description from './description.md' with { type: 'text' };
import { registerTools } from './tools';

/** 创建 MCP server；`nameSuffix` 非空时 serverInfo.name 为 `swan-lake-<nameSuffix>` */
export function createServer(nameSuffix?: string): McpServer {
  const suffix = nameSuffix?.trim();
  const server = new McpServer(
    {
      name: suffix ? `swan-lake-${suffix}` : 'swan-lake',
      version: packageJson.version,
    },
    { instructions: description },
  );

  registerTools(server);
  return server;
}
