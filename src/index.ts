#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import cac from 'cac';
import packageJson from '../package.json';
import { startHttpServer } from './http/server';
import { configureCacheTtl, LANHU_COOKIE_HEADER } from './lanhu/api/client-config';
import { configureScreenshotAllowlist } from './lanhu/compare/raster';
import { startAxurePreviewServer } from './lanhu/document/axure/preview-server';
import { createServer } from './server';
import { enableHttpFileOutput } from './tool-result';
import { parseCacheTtlMs } from './utils/cache';

const cli = cac('swan-lake');

const DEFAULT_HTTP_PORT = 3000;

interface RootOptions {
  nameSuffix?: string;
  cacheTtl?: string | number;
  http?: boolean;
  host?: string;
  port?: string | number;
  publicUrl?: string;
  screenshotAllow?: string | number;
  /** cac 把 --no-cookie 解析成 cookie=false */
  cookie?: boolean;
}

function parsePort(raw: string | number | undefined): number {
  if (raw === undefined) return DEFAULT_HTTP_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`无效的 --port：${raw}`);
  }
  return port;
}

const rootCommand = cli.command('');

rootCommand
  .option('--name-suffix <suffix>', 'serverInfo.name 后缀，最终名称为 swan-lake-<suffix>')
  .option('--cache-ttl <seconds>', '响应缓存时长（秒），0 表示禁用缓存，默认 600')
  .option('--http', '启用 HTTP 模式（MCP Streamable HTTP），默认 stdio')
  .option('--host <host>', 'HTTP 监听地址，默认 127.0.0.1')
  .option('--port <port>', `HTTP 监听端口，默认 ${DEFAULT_HTTP_PORT}；0 表示随机端口`)
  .option(
    '--public-url <url>',
    '文件下载 URL 的基准地址（可含端口，不再拼接 --port）；不传时使用 <server-url> 占位符',
  )
  .option(
    '--screenshot-allow <hosts>',
    'screenshot_url 允许访问的域名/IP，逗号分隔；默认不允许任何主机，* 表示全部放行（不推荐）',
  )
  .option(
    '--no-cookie',
    `不要求服务端 LANHU_COOKIE，改为从请求头 ${LANHU_COOKIE_HEADER} 读取 Cookie`,
  )
  .action(async (options: RootOptions) => {
    let ttlMs: number;
    try {
      ttlMs = parseCacheTtlMs(options.cacheTtl);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
      return;
    }
    configureCacheTtl(ttlMs);
    configureScreenshotAllowlist(options.screenshotAllow);

    const noCookie = options.cookie === false;
    if (!options.http) {
      if (noCookie) {
        console.error('--no-cookie 仅在 --http 模式下可用');
        process.exitCode = 1;
        return;
      }
      void serveStdio(() => createServer(options.nameSuffix));
      console.error('swan-lake MCP server running on stdio');
    } else {
      let port: number;
      try {
        port = parsePort(options.port);
      } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
        return;
      }

      enableHttpFileOutput(options.publicUrl);
      if (noCookie && !process.env.LANHU_COOKIE) {
        console.error(`未设置 LANHU_COOKIE：客户端必须在请求头中携带 ${LANHU_COOKIE_HEADER}`);
      }

      const token = process.env.SWAN_LAKE_TOKEN || undefined;

      try {
        const server = await startHttpServer({
          nameSuffix: options.nameSuffix,
          host: options.host,
          port,
          token,
          noCookie,
        });
        console.error(`swan-lake MCP server listening on ${server.url}`);
      } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      }
    }
  });

// cac 会给 --no-* 选项补上 default:true，help 里显示 (default: true) 容易误解成默认开启，这里去掉
const noCookieOption = rootCommand.options.find((option) => option.negated);
if (noCookieOption) noCookieOption.config.default = undefined;

cli
  .command(
    'axure-server <mapping>',
    '启动 Axure 页面交互预览服务，mapping 可以是本地文件路径，或 HTTP 模式返回的 URL',
  )
  .option('--host <host>', '监听地址，默认 127.0.0.1')
  .option('--port <port>', '监听端口，默认随机分配')
  .action(async (mapping: string, options: { host?: string; port?: string }) => {
    try {
      const port = options.port === undefined ? 0 : Number(options.port);
      if (!Number.isInteger(port)) {
        throw new Error(`无效端口：${options.port}`);
      }

      const server = await startAxurePreviewServer({
        mapping,
        host: options.host,
        port,
        token: process.env.SWAN_LAKE_TOKEN || undefined,
      });
      console.log(`Axure 预览已启动：${server.url}`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  });

/** cac 会把 `--cache-ttl -1` 的负数当成未知选项，合并为 `--cache-ttl=-1` 走统一校验 */
function normalizeCacheTtlArg(argv: string[]): string[] {
  const index = argv.indexOf('--cache-ttl');
  const value = argv[index + 1];
  if (index === -1 || value === undefined || !/^-\d/.test(value)) return argv;
  return [...argv.slice(0, index), `--cache-ttl=${value}`, ...argv.slice(index + 2)];
}

cli.help();
cli.version(packageJson.version);
cli.parse(normalizeCacheTtlArg(process.argv));
