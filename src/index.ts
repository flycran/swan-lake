#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import cac from 'cac';
import packageJson from '../package.json';
import { startAxurePreviewServer } from './lanhu/document/axure/preview-server';
import { createServer } from './server';

const cli = cac('swan-lake');

cli
  .command('')
  .option('--name-suffix <suffix>', 'serverInfo.name 后缀，最终名称为 swan-lake-<suffix>')
  .action((options: { nameSuffix?: string }) => {
    void serveStdio(() => createServer(options.nameSuffix));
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

cli.help();
cli.version(packageJson.version);
cli.parse();
