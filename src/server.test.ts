import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from './server';

/** 通过内存传输把 client 连到被测 server */
async function connectClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('server 服务端', () => {
  it('暴露已注册的工具', async () => {
    const client = await connectClient();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual([
      'listTeams',
      'listTeamProjects',
      'listProjectImages',
      'listProjectSectors',
      'getProjectBoardMap',
      'getDesignVdom',
      'generateDesignCode',
      'runDesignRuntime',
      'downloadDesignImage',
      'downloadDesignSlice',
      'getDesignNodeImage',
      'compareDesignImage',
      'listProductDocuments',
      'downloadProductDocuments',
      'getProductDocumentPages',
      'getProductDocumentPage',
    ]);
  });

  it('未配置名称时 serverInfo.name 为 swan-lake', async () => {
    const client = await connectClient();
    expect(client.getServerVersion()?.name).toBe('swan-lake');
  });

  it('读取 SWAN_LAKE_SERVER_NAME 作为 serverInfo.name', async () => {
    vi.stubEnv('SWAN_LAKE_SERVER_NAME', 'swan-lake-account-a');
    const client = await connectClient();
    expect(client.getServerVersion()?.name).toBe('swan-lake-account-a');
  });
});
