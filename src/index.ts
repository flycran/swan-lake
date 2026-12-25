#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import cac from 'cac';
import packageJson from '../package.json';
import { configureCacheTtl } from './lanhu/api/client-config';
import { startAxurePreviewServer } from './lanhu/document/axure/preview-server';
import { createServer } from './server';
import { parseCacheTtlMs } from './utils/cache';

const cli = cac('swan-lake');

cli
  .command('')
  .option('--name-suffix <suffix>', 'serverInfo.name 后缀，最终名称为 swan-lake-<suffix>')
  .option('--cache-ttl <seconds>', '响应缓存时长（秒），0 表示禁用缓存，默认 600')
  .option('--write', '开启写入类工具（评论增删改）；默认关闭，不传时不注册这些工具')
  .action((options: { nameSuffix?: string; cacheTtl?: string | number; write?: boolean }) => {
    let ttlMs: number;
    try {
      ttlMs = parseCacheTtlMs(options.cacheTtl);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
      return;
    }
    configureCacheTtl(ttlMs);

    void serveStdio(() =>
      createServer({ nameSuffix: options.nameSuffix, writable: options.write === true }),
    );
    console.error('swan-lake MCP server running on stdio');
  });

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
