import { McpServer } from '@modelcontextprotocol/server';
import packageJson from '../package.json';
import description from './description.md' with { type: 'text' };
import writeDescription from './description-write.md' with { type: 'text' };
import { registerTools } from './tools';

export interface ServerOptions {
  /** serverInfo.name 后缀，最终名称为 swan-lake-<suffix> */
  nameSuffix?: string;
  /** 是否注册写入类工具（评论增删改）；默认关闭，需要通过 `--write` 显式开启 */
  writable?: boolean;
}

/** 创建 MCP server；写入类工具只在 writable 开启时注册 */
export function createServer(options: ServerOptions = {}): McpServer {
  const suffix = options.nameSuffix?.trim();
  const writable = options.writable === true;
  const server = new McpServer(
    {
      name: suffix ? `swan-lake-${suffix}` : 'swan-lake',
      version: packageJson.version,
    },
    {
      instructions: writable
        ? `${description}
${writeDescription}`
        : description,
    },
  );

  registerTools(server, { writable });
  return server;
}
