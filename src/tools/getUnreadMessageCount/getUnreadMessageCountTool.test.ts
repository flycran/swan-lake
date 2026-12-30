import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getUnreadMessageCount } from '../../api/sdk.gen';
import { ApiBusinessError } from '../../lanhu/api/client-config';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({ getUnreadMessageCount: vi.fn() }));

const mockedApi = vi.mocked({ getUnreadMessageCount });

const project_id = '11111111-1111-4111-8111-111111111111';

async function connectClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

let client: Client;

beforeEach(async () => {
  vi.clearAllMocks();
  mockedApi.getUnreadMessageCount.mockResolvedValue({
    data: { code: '00000', msg: 'success', result: { all: 3 } },
  } as never);
  client = await connectClient();
});

function callTool(args: Record<string, unknown> = {}): Promise<any> {
  return client.callTool({ name: 'getUnreadMessageCount', arguments: args });
}

describe('getUnreadMessageCountTool', () => {
  it('默认不限定模板类别，返回未读数', async () => {
    const result = await callTool();

    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toEqual({ count: 3 });
    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledWith(
      expect.objectContaining({
        query: { source_type: 'all' },
      }),
    );
  });

  it('按 source_type 取对应 key 的未读数，并透传 project_id', async () => {
    mockedApi.getUnreadMessageCount.mockResolvedValue({
      data: { code: '00000', msg: 'success', result: { project: 2 } },
    } as never);

    const result = await callTool({ source_type: 'project', project_id });

    expect(JSON.parse(result.content[0].text)).toEqual({ count: 2 });
    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledWith(
      expect.objectContaining({
        query: {
          source_type: 'project',
          project_id,
        },
      }),
    );
  });

  it('透传 template_type 与 team_id', async () => {
    mockedApi.getUnreadMessageCount.mockResolvedValue({
      data: { code: '00000', msg: 'success', result: { all: 1 } },
    } as never);

    await callTool({
      team_id: '22222222-2222-4222-8222-222222222222',
      template_type: 'image',
    });

    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledWith(
      expect.objectContaining({
        query: {
          source_type: 'all',
          tenant_id: '22222222-2222-4222-8222-222222222222',
          template_type: 'image',
        },
      }),
    );
  });

  it('接口失败时返回错误信息', async () => {
    mockedApi.getUnreadMessageCount.mockRejectedValue(new ApiBusinessError('10001', '未登录'));

    const result = await callTool();

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('未登录');
  });
});
