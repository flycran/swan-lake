import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnvelopeOfUserDetail } from '../../api';
import { getUserDetail } from '../../api/sdk.gen';
import { ApiBusinessError } from '../../lanhu/api/client-config';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({ getUserDetail: vi.fn() }));

const mockedApi = vi.mocked({ getUserDetail });

const team_id = '11111111-1111-4111-8111-111111111111';

const envelope: EnvelopeOfUserDetail = {
  code: '00000',
  msg: 'success',
  result: {
    id: 'u1',
    name: 'Flycran.星宿',
    nickname: 'Flycran',
    avatar: '',
    color: 'purple',
    email: 'flycran@example.com',
    mobile: '18900000000',
  },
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
  mockedApi.getUserDetail.mockResolvedValue({ data: envelope } as never);
  client = await connectClient();
});

function callTool(args: Record<string, unknown> = {}): Promise<any> {
  return client.callTool({ name: 'getCurrentUser', arguments: args });
}

describe('getCurrentUserTool', () => {
  it('只返回 name 与 nickname，不返回用户 id 和联系方式', async () => {
    const result = await callTool();

    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toEqual({
      name: 'Flycran.星宿',
      nickname: 'Flycran',
    });
    expect(mockedApi.getUserDetail).toHaveBeenCalledWith(
      expect.objectContaining({ query: { team_id: undefined } }),
    );
  });

  it('传 team_id 时透传给接口，返回团队昵称', async () => {
    await callTool({ team_id });

    expect(mockedApi.getUserDetail).toHaveBeenCalledWith(
      expect.objectContaining({ query: { team_id } }),
    );
  });

  it('接口失败时返回错误信息', async () => {
    mockedApi.getUserDetail.mockRejectedValue(new ApiBusinessError('10001', '未登录'));

    const result = await callTool();

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('未登录');
  });
});
