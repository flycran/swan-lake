import { mkdirSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { Hono } from 'hono';
import {
  configureHeaderCookieMode,
  LANHU_COOKIE_HEADER,
  runWithRequestCookie,
} from '../lanhu/api/client-config';
import { createServer } from '../server';
import { HTTP_FILE_DIR } from '../tool-result';

export interface HttpServerOptions {
  nameSuffix?: string;
  host?: string;
  port?: number;
  /** 设置后 /mcp 需要 Authorization: Bearer <token> */
  token?: string;
  /** 不要求服务端 Cookie：每次请求从 X-Lanhu-Cookie 请求头读取 */
  noCookie?: boolean;
}

export interface HttpServerHandle {
  /** MCP 端点地址 */
  url: string;
  close(): Promise<void>;
}

/** 启动 HTTP 模式的 MCP server：/mcp 提供 MCP，/files/* 提供工具输出的文件 */
export function startHttpServer(options: HttpServerOptions = {}): Promise<HttpServerHandle> {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 3000;

  mkdirSync(HTTP_FILE_DIR, { recursive: true });
  configureHeaderCookieMode(Boolean(options.noCookie));

  const mcpHandler = createMcpHandler(() => createServer(options.nameSuffix));
  const app = new Hono();

  app.all('/mcp', async (c) => {
    if (
      options.token !== undefined &&
      c.req.header('authorization') !== `Bearer ${options.token}`
    ) {
      return new Response('Unauthorized', {
        status: 401,
        headers: { 'WWW-Authenticate': 'Bearer' },
      });
    }
    const cookie = options.noCookie ? c.req.header(LANHU_COOKIE_HEADER) : undefined;
    return runWithRequestCookie(cookie, () => mcpHandler.fetch(c.req.raw));
  });

  app.use('/files/*', async (c, next) => {
    await next();
    // 导出文件与 /mcp 同源，禁止页面里的任何脚本执行
    c.res.headers.set('Content-Security-Policy', "script-src 'none'");
  });

  app.on(
    ['GET', 'HEAD'],
    '/files/*',
    serveStatic({
      root: HTTP_FILE_DIR,
      rewriteRequestPath: (pathname) => pathname.slice('/files'.length),
    }),
  );

  return new Promise((resolve, reject) => {
    const server = serve({ fetch: app.fetch, hostname: host, port }, (info) => {
      const urlHost = host.includes(':') ? `[${host}]` : host;
      resolve({
        url: `http://${urlHost}:${info.port}/mcp`,
        close: async () => {
          await mcpHandler.close();
          await new Promise<void>((done, fail) => {
            server.close((error) => (error ? fail(error) : done()));
          });
        },
      });
    });
    server.once('error', reject);
  });
}
