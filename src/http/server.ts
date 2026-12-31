import { mkdirSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { type Context, Hono, type Next } from 'hono';
import {
  configureHeaderCookieMode,
  LANHU_COOKIE_HEADER,
  runWithRequestCookie,
} from '../lanhu/api/client-config';
import { DOCUMENT_HTTP_ROUTE, documentStoreDir } from '../lanhu/document/store';
import { createServer } from '../server';
import { HTTP_FILE_DIR } from '../tool-result';

export interface HttpServerOptions {
  nameSuffix?: string;
  host?: string;
  port?: number;
  /** 设置后 /mcp 与静态托管都需要 Authorization: Bearer <token> */
  token?: string;
  /** 不要求服务端 Cookie：每次请求从 X-Lanhu-Cookie 请求头读取 */
  noCookie?: boolean;
}

export interface HttpServerHandle {
  /** MCP 端点地址 */
  url: string;
  close(): Promise<void>;
}

/** 启动 HTTP 模式的 MCP server：/mcp 提供 MCP，/files 与 /axure 提供工具输出的文件 */
export function startHttpServer(options: HttpServerOptions = {}): Promise<HttpServerHandle> {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 3000;

  mkdirSync(HTTP_FILE_DIR, { recursive: true });
  mkdirSync(documentStoreDir(), { recursive: true });
  configureHeaderCookieMode(Boolean(options.noCookie));

  const mcpHandler = createMcpHandler(() => createServer(options.nameSuffix));
  const app = new Hono();

  const requireToken = async (c: Context, next: Next) => {
    if (
      options.token !== undefined &&
      c.req.header('authorization') !== `Bearer ${options.token}`
    ) {
      return new Response('Unauthorized', {
        status: 401,
        headers: { 'WWW-Authenticate': 'Bearer' },
      });
    }
    await next();
  };

  // 静态托管与 /mcp 同源，禁止页面里的任何脚本执行
  const noScript = async (c: Context, next: Next) => {
    await next();
    c.res.headers.set('Content-Security-Policy', "script-src 'none'");
  };

  for (const path of ['/mcp', '/files/*', `${DOCUMENT_HTTP_ROUTE}/*`]) app.use(path, requireToken);
  for (const path of ['/files/*', `${DOCUMENT_HTTP_ROUTE}/*`]) app.use(path, noScript);

  app.all('/mcp', async (c) => {
    const cookie = options.noCookie ? c.req.header(LANHU_COOKIE_HEADER) : undefined;
    return runWithRequestCookie(cookie, () => mcpHandler.fetch(c.req.raw));
  });

  app.on(
    ['GET', 'HEAD'],
    '/files/*',
    serveStatic({
      root: HTTP_FILE_DIR,
      rewriteRequestPath: (pathname) => pathname.slice('/files'.length),
    }),
  );

  app.on(
    ['GET', 'HEAD'],
    `${DOCUMENT_HTTP_ROUTE}/*`,
    serveStatic({
      root: documentStoreDir(),
      rewriteRequestPath: (pathname) => pathname.slice(DOCUMENT_HTTP_ROUTE.length),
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
