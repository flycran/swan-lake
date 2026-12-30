import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnvelopeOfAbstractFileList } from '../../api';
import { listTeamProjects } from '../../api/sdk.gen';
import { ApiBusinessError } from '../../lanhu/api/client-config';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({
  listTeamProjects: vi.fn(),
}));

const mockedApi = vi.mocked({ listTeamProjects });

const team_id = 'e2892166-d5f7-44e4-93ce-f408ffb2336e';

const rawFiles = [
  {
    id: 1,
    sourceName: 'swan-lake',
    sourceType: 'dc_prj',
    sourceId: '8c1c2b2c-b4b8-4f35-a0fb-d87bc293b52e',
    parentId: 0,
    updateTime: 1700000000,
  },
  {
    id: 2,
    sourceName: 'demo',
    sourceType: 'dc_prj',
    sourceId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    parentId: 0,
    updateTime: 1700000100,
  },
];

const allProjects = rawFiles.map((e) => ({
  id: e.id,
  name: e.sourceName,
  type: e.sourceType,
  project_id: e.sourceId,
  parent_id: e.parentId,
  update_time: e.updateTime,
}));

function mockSuccess(): void {
  mockedApi.listTeamProjects.mockResolvedValue({
    data: {
      code: 0,
      msg: 'success',
      data: rawFiles,
    } as unknown as EnvelopeOfAbstractFileList,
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

function callTool(args: Record<string, unknown>): Promise<any> {
  return client.callTool({ name: 'listTeamProjects', arguments: args });
}

function payloadOf(result: any): any {
  expect(result.content).toHaveLength(1);
  expect(result.content[0].type).toBe('text');
  return JSON.parse(result.content[0].text);
}

describe('listTeamProjectsTool', () => {
  it('以 tenantId 请求团队项目并返回常用字段', async () => {
    const payload = payloadOf(await callTool({ team_id }));

    expect(payload.total).toBe(rawFiles.length);
    expect(payload.projects).toEqual(allProjects);
    expect(mockedApi.listTeamProjects).toHaveBeenCalledWith(
      expect.objectContaining({ body: { tenantId: team_id, parentId: 0 } }),
    );
  });

  it('parent_id 显式传入时按小驼峰 parentId 请求子文件夹', async () => {
    await callTool({ team_id, parent_id: 42 });

    expect(mockedApi.listTeamProjects).toHaveBeenCalledWith(
      expect.objectContaining({ body: { tenantId: team_id, parentId: 42 } }),
    );
  });

  it('非 dc_prj 条目保留 source_id，不伪装成 project_id', async () => {
    mockedApi.listTeamProjects.mockResolvedValue({
      data: {
        code: 0,
        msg: 'success',
        data: [
          {
            id: 9,
            sourceName: '归档',
            sourceType: 'folder',
            sourceId: 'folder-entry-9',
            parentId: 0,
          },
        ],
      },
    } as never);

    const payload = payloadOf(await callTool({ team_id }));

    expect(payload.projects[0]).toEqual({
      id: 9,
      name: '归档',
      type: 'folder',
      source_id: 'folder-entry-9',
      parent_id: 0,
    });
  });

  it('search 只保留名称命中的项目，total 为过滤后的数量', async () => {
    const payload = payloadOf(await callTool({ team_id, search: 'swan' }));

    expect(payload.total).toBe(1);
    expect(payload.projects).toEqual(allProjects.slice(0, 1));
  });

  it('按 limit/offset 分页', async () => {
    const payload = payloadOf(await callTool({ team_id, limit: 1, offset: 1 }));

    expect(payload.projects).toEqual(allProjects.slice(1, 2));
  });

  it('业务码非 0 时报错，正文为 msg', async () => {
    mockedApi.listTeamProjects.mockRejectedValue(new ApiBusinessError(10001, '无权限访问该团队'));

    const result = await callTool({ team_id });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe('# 工具执行异常\n\n无权限访问该团队');
  });

  it('请求错误时返回错误文本', async () => {
    mockedApi.listTeamProjects.mockRejectedValue(new Error('boom'));

    const result = await callTool({ team_id });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('boom');
  });
});
