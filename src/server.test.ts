import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { createServer } from './server';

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

  it('保持实验标记与工具元数据一致', async () => {
    const client = await connectClient();
    const { tools } = await client.listTools();
    const experimentalTools = new Set([
      'compareDesignImage',
      'listProductDocuments',
      'downloadProductDocuments',
      'getProductDocumentPages',
      'getProductDocumentPage',
    ]);

    for (const tool of tools) {
      const hasMetadata = tool._meta?.['swan-lake/experimental'] === true;
      const hasTitle = tool.title?.includes('（实验性）') ?? false;
      const hasDescription = tool.description?.startsWith('【实验性】') ?? false;
      expect(hasMetadata, `${tool.name} 的 experimental meta`).toBe(hasTitle);
      expect(hasMetadata, `${tool.name} 的 description experimental 标记`).toBe(hasDescription);
      expect(hasMetadata, `${tool.name} 的 experimental 状态`).toBe(
        experimentalTools.has(tool.name),
      );
    }
  });
});
