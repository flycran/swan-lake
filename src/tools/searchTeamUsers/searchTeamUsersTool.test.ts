import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnvelopeOfTeamUserSearchResult } from '../../api';
import { searchTeamUsers } from '../../api/sdk.gen';
import { ApiBusinessError } from '../../lanhu/api/client-config';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({ searchTeamUsers: vi.fn() }));

const mockedApi = vi.mocked({ searchTeamUsers });

const team_id = '11111111-1111-4111-8111-111111111111';

const records = [
  {
    bucket: 'user',
    user_id: 'u1',
    username: 'Flycran.星宿',
    nickname: 'Flycran',
    mobile: '18900000000',
    email: 'flycran@example.com',
    avatar: '',
    team_avatar: '',
    color: 'purple',
  },
];

const envelope: EnvelopeOfTeamUserSearchResult = {
  code: 0,
  msg: 'Success',
  result: { total: 1, records },
};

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
  mockedApi.searchTeamUsers.mockResolvedValue({ data: envelope } as never);
  client = await connectClient();
});

function callTool(args: Record<string, unknown> = {}): Promise<any> {
  return client.callTool({ name: 'searchTeamUsers', arguments: args });
}

function payloadOf(result: any): any {
  expect(result.content).toHaveLength(1);
  return JSON.parse(result.content[0].text);
}

describe('searchTeamUsersTool', () => {
  it('只返回 user_id / username / nickname，不暴露手机号邮箱', async () => {
    const payload = payloadOf(await callTool({ team_id }));

    expect(payload).toEqual({
      total: 1,
      users: [{ user_id: 'u1', username: 'Flycran.星宿', nickname: 'Flycran' }],
    });
    expect(mockedApi.searchTeamUsers).toHaveBeenCalledWith(
      expect.objectContaining({
        query: { team_id, keyword: undefined, page_num: 1, page_size: 20 },
      }),
    );
  });

  it('透传关键词与 limit', async () => {
    mockedApi.searchTeamUsers.mockResolvedValue({
      data: { code: 0, msg: 'Success', result: { total: 0, records: [] } },
    } as never);

    const payload = payloadOf(await callTool({ team_id, keyword: 'Fly', limit: 5 }));

    expect(payload).toEqual({ total: 0, users: [] });
    expect(mockedApi.searchTeamUsers).toHaveBeenCalledWith(
      expect.objectContaining({
        query: { team_id, keyword: 'Fly', page_num: 1, page_size: 5 },
      }),
    );
  });

  it('业务失败时返回错误信息', async () => {
    mockedApi.searchTeamUsers.mockRejectedValue(new ApiBusinessError(30000, '团队信息获取失败'));

    const result = await callTool({ team_id });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('团队信息获取失败');
  });
});
