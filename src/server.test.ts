import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { createServer } from './server';

/** 通过内存传输把 client 连到被测 server */
async function connectClient(options?: {
  nameSuffix?: string;
  writable?: boolean;
}): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer(options);
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

describe('server 服务端', () => {
  it('默认只注册只读工具，不注册写入工具', async () => {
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
      'getCurrentUser',
      'searchTeamUsers',
      'getUnreadMessageCount',
      'listMessages',
    ]);
  });

  it('writable 开启后才注册写入工具', async () => {
    const client = await connectClient({ writable: true });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        'createBoardComment',
        'updateBoardComment',
        'deleteBoardComment',
        'createImageComment',
        'updateImageComment',
        'deleteImageComment',
        'markCommentRead',
        'markAllMessagesRead',
      ]),
    );
  });

  it('未配置名称时 serverInfo.name 为 swan-lake', async () => {
    const client = await connectClient();
    expect(client.getServerVersion()?.name).toBe('swan-lake');
  });

  it('指定后缀时 serverInfo.name 为 swan-lake-<后缀>', async () => {
    const client = await connectClient({ nameSuffix: 'account-a' });
    expect(client.getServerVersion()?.name).toBe('swan-lake-account-a');
  });
});
