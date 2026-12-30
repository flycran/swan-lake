import { McpServer } from '@modelcontextprotocol/server';
import packageJson from '../package.json';
import description from './description.md' with { type: 'text' };
import writeDescription from './description-write.md' with { type: 'text' };
import { startUnreadMessagePoller } from './lanhu/message/message';
import { registerUnreadMessageCountResource } from './resources/unreadMessageCount';
import { registerTools } from './tools';

export interface ServerOptions {
  /** serverInfo.name 后缀，最终名称为 swan-lake-<suffix> */
  nameSuffix?: string;
  /** 是否注册评论写入工具（增删改） */
  writable?: boolean;
  /** 消息中心未读通知轮询间隔（毫秒）；0 或省略时不轮询 */
  pollIntervalMs?: number;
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
  const pollIntervalMs = options.pollIntervalMs ?? 0;
  const poller = pollIntervalMs > 0 ? startUnreadMessagePoller(pollIntervalMs) : undefined;
  if (poller) server.server.onclose = () => poller.stop();
  registerUnreadMessageCountResource(server, poller);
  return server;
}
