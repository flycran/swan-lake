#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import cac from 'cac';
import packageJson from '../package.json';
import { configureCacheTtl, parseCacheTtlMs } from './lanhu/api/query-client';
import { startAxurePreviewServer } from './lanhu/document/axure/preview-server';
import { parsePollIntervalMs } from './lanhu/message/message';
import { createServer } from './server';

const cli = cac('swan-lake');

cli
  .command('')
  .option('--name-suffix <suffix>', 'serverInfo.name 后缀，最终名称为 swan-lake-<suffix>')
  .option('--cache-ttl <seconds>', '响应缓存时长（秒），0 表示禁用缓存，默认 600')
  .option('--poll-interval <seconds>', '消息中心未读通知轮询间隔（秒），0 表示禁用轮询，默认 60')
  .option('--write', '开启评论写入类工具（增删改）')
  .action(
    (options: {
      nameSuffix?: string;
      cacheTtl?: string | number;
      pollInterval?: string | number;
      write?: boolean;
    }) => {
      let ttlMs: number;
      let pollIntervalMs: number;
      try {
        ttlMs = parseCacheTtlMs(options.cacheTtl);
        pollIntervalMs = parsePollIntervalMs(options.pollInterval);
      } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
        return;
      }
      configureCacheTtl(ttlMs);

      void serveStdio(() =>
        createServer({
          nameSuffix: options.nameSuffix,
          writable: options.write === true,
          pollIntervalMs,
        }),
      );
      console.error('swan-lake MCP server running on stdio');
    },
  );

cli
  .command('axure serve <mapping>', '启动 Axure 页面交互预览服务')
  .option('--host <host>', '监听地址，默认 127.0.0.1')
  .option('--port <port>', '监听端口，默认随机分配')
  .action(async (mapping: string, options: { host?: string; port?: string }) => {
    try {
      const port = options.port === undefined ? 0 : Number(options.port);
      if (!Number.isInteger(port)) {
        throw new Error(`无效端口：${options.port}`);
      }

      const server = await startAxurePreviewServer({
        mappingPath: mapping,
        host: options.host,
        port,
      });
      console.log(`axure serve run on ${server.url}`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  });

/** cac 会把 `--cache-ttl -1` / `--poll-interval -1` 的负数当成未知选项，合并成 `--选项=值` 走统一校验 */
function normalizeNegativeOptionValues(argv: string[]): string[] {
  let normalized = argv;
  for (const name of ['--cache-ttl', '--poll-interval']) {
    const index = normalized.indexOf(name);
    const value = normalized[index + 1];
    if (index === -1 || value === undefined || !/^-\d/.test(value)) continue;
    normalized = [
      ...normalized.slice(0, index),
      `${name}=${value}`,
      ...normalized.slice(index + 2),
    ];
  }
  return normalized;
}

cli.help();
cli.version(packageJson.version);
cli.parse(normalizeNegativeOptionValues(process.argv));
