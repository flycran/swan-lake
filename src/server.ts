import { McpServer } from '@modelcontextprotocol/server';
import packageJson from '../package.json';
import description from './description.md' with { type: 'text' };
import { registerTools } from './tools';

export function createServer(): McpServer {
  const server = new McpServer(
    { name: 'swan-lake', version: packageJson.version },
    { instructions: description },
  );

  registerTools(server);
  return server;
}
