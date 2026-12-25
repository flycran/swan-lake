import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnvelopeOfUserTeams } from '../../api';
import { listUserTeams } from '../../api';
import { createServer } from '../../server';
import { createCachedFetch } from '../../utils/cache';

vi.mock('../../api', () => ({
  listUserTeams: vi.fn(),
}));

const mockedApi = vi.mocked({ listUserTeams });

const rawTeams = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: '设计团队',
    member_num: 12,
    is_team_owner: true,
    expire_time: 'Wed, 07 Jun 2023 17:49:42 GMT',
    left_days: 30,
    role: { display: '超级管理员', name: 'superadmin', code: '201' },
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: '前端团队',
    member_num: 5,
    is_team_owner: false,
    role: { name: 'member', code: '203' },
  },
];

const allTeams = rawTeams.map((e) => ({
  id: e.id,
  name: e.name,
}));

function mockSuccess(): void {
  mockedApi.listUserTeams.mockResolvedValue({
    data: { code: '00000', msg: 'success', result: rawTeams } as unknown as EnvelopeOfUserTeams,
  } as never);
}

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
  mockSuccess();
  client = await connectClient();
});

function callTool(args: Record<string, unknown> = {}): Promise<any> {
  return client.callTool({ name: 'listTeams', arguments: args });
}

function payloadOf(result: any): any {
  expect(result.content).toHaveLength(1);
  expect(result.content[0].type).toBe('text');
  return JSON.parse(result.content[0].text);
}

describe('listTeamsTool', () => {
  it('只返回团队 id 与名称（其余账号字段不暴露）', async () => {
    const payload = payloadOf(await callTool());

    expect(payload.total).toBe(rawTeams.length);
    expect(payload.teams).toEqual(allTeams);
    expect(mockedApi.listUserTeams).toHaveBeenCalledWith({
      query: { need_open_related: 'true' },
    });
  });

  it('search 只保留名称命中的团队，total 为过滤后的数量', async () => {
    const payload = payloadOf(await callTool({ search: '前端' }));

    expect(payload.total).toBe(1);
    expect(payload.teams).toEqual(allTeams.slice(1));
  });

  it('按 limit/offset 分页', async () => {
    const payload = payloadOf(await callTool({ limit: 1, offset: 1 }));

    expect(payload.teams).toEqual(allTeams.slice(1, 2));
  });

  it('业务码非 00000 时报错，正文为 msg', async () => {
    mockedApi.listUserTeams.mockResolvedValue({
      data: { code: '10001', msg: '登录已过期' },
    } as never);

    const result = await callTool();
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe('# 工具执行异常\n\n登录已过期');
  });

  it('请求错误时返回错误文本', async () => {
    mockedApi.listUserTeams.mockResolvedValue({ error: new Error('boom') } as never);

    const result = await callTool();
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('boom');
  });

  it('no_cache 跳过缓存读取并刷新缓存，后续调用拿到新值', async () => {
    let upstreamName = '旧名字';
    let fetchCalls = 0;
    const cachedFetch = createCachedFetch({
      fetch: async () => {
        fetchCalls += 1;
        return new Response(
          JSON.stringify({
            code: '00000',
            msg: 'success',
            result: [{ id: rawTeams[0].id, name: upstreamName }],
          }),
          { headers: { 'content-type': 'application/json' } },
        );
      },
    });
    mockedApi.listUserTeams.mockImplementation(
      async () =>
        ({
          data: await (await cachedFetch('https://lanhuapp.com/api/user/teams')).json(),
        }) as never,
    );

    expect(payloadOf(await callTool()).teams).toEqual([{ id: rawTeams[0].id, name: '旧名字' }]);
    expect(payloadOf(await callTool()).teams).toEqual([{ id: rawTeams[0].id, name: '旧名字' }]);
    expect(fetchCalls).toBe(1);

    upstreamName = '新名字';
    expect(payloadOf(await callTool({ no_cache: true })).teams).toEqual([
      { id: rawTeams[0].id, name: '新名字' },
    ]);
    expect(fetchCalls).toBe(2);

    expect(payloadOf(await callTool()).teams).toEqual([{ id: rawTeams[0].id, name: '新名字' }]);
    expect(fetchCalls).toBe(2);
  });
});
