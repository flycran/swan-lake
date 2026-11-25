import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import type { SwanLakeConfig } from './config';
import { createServer } from './server';

const testConfig: SwanLakeConfig = {
  serverName: 'swan-lake-test',
  serverVersion: '0.0.0',
};

/** 通过内存传输把 client 连到被测 server */
async function connectClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

describe('server 服务端', () => {
  it('暴露已注册的工具', async () => {
    const client = await connectClient();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain('ping');
  });

  it('能正常响应 ping 工具', async () => {
    const client = await connectClient();
    const result = await client.callTool({ name: 'ping', arguments: {} });
    expect(result.content).toEqual([{ type: 'text', text: 'pong' }]);
  });
});
