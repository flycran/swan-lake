import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { markMessagesRead } from '../../api/sdk.gen';
import { ApiBusinessError } from '../../lanhu/api/client-config';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({ markMessagesRead: vi.fn() }));

const mockedApi = vi.mocked({ markMessagesRead });

const project_id = '11111111-1111-4111-8111-111111111111';
const team_id = '22222222-2222-4222-8222-222222222222';

async function connectClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer({ writable: true });
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

let client: Client;

beforeEach(async () => {
  vi.clearAllMocks();
  mockedApi.markMessagesRead.mockResolvedValue({
    data: { code: '00000', msg: 'success', result: '' },
  } as never);
  client = await connectClient();
});

function callTool(args: Record<string, unknown> = {}): Promise<any> {
  return client.callTool({ name: 'markAllMessagesRead', arguments: args });
}

describe('markAllMessagesReadTool', () => {
  it('默认把消息全部标为已读（不限定模板类别）', async () => {
    const result = await callTool();

    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toEqual({ ok: true });
    expect(mockedApi.markMessagesRead).toHaveBeenCalledWith({
      throwOnError: true,
      body: {
        source_type: 'all',
        read_all: true,
      },
    });
  });

  it('透传范围与项目、团队限定', async () => {
    await callTool({ source_type: 'project', project_id, team_id });

    expect(mockedApi.markMessagesRead).toHaveBeenCalledWith({
      throwOnError: true,
      body: {
        source_type: 'project',
        read_all: true,
        tenant_id: team_id,
        project_id,
      },
    });
  });

  it('透传 template_type', async () => {
    await callTool({ template_type: 'comment_image' });

    expect(mockedApi.markMessagesRead).toHaveBeenCalledWith({
      throwOnError: true,
      body: {
        source_type: 'all',
        read_all: true,
        template_type: 'comment_image',
      },
    });
  });

  it('接口失败时返回错误信息', async () => {
    mockedApi.markMessagesRead.mockRejectedValue(new ApiBusinessError('19991', '参数校验错误'));

    const result = await callTool();

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('参数校验错误');
  });
});
