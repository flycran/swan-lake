import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnvelopeOfProductDocuments } from '../../api';
import { listProductDocuments } from '../../api';
import { createServer } from '../../server';

vi.mock('../../api', () => ({
  listProductDocuments: vi.fn(),
}));

const mockedApi = vi.mocked({ listProductDocuments });

const team_id = '914246fe-fa85-4b05-a229-bf0626808952';
const project_id = '8c1c2b2c-b4b8-4f35-a0fb-d87bc293b52e';

const documents = [
  { id: 'doc-1', name: '交互文档', type: 'axure' },
  { id: 'doc-2', name: '护理培训与考核', type: 'word' },
];

function mockSuccess(): void {
  mockedApi.listProductDocuments.mockResolvedValue({
    data: { code: 0, msg: 'success', result: { resources: documents } },
  } as unknown as EnvelopeOfProductDocuments as never);
}

function mockMissingPayload(): void {
  mockedApi.listProductDocuments.mockResolvedValue({
    data: { code: 0, msg: 'success' },
  } as unknown as EnvelopeOfProductDocuments as never);
}

/** 通过内存传输把 client 连到被测 server */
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
  return client.callTool({ name: 'listProductDocuments', arguments: args });
}

function payloadOf(result: any): any {
  expect(result.content).toHaveLength(1);
  expect(result.content[0].type).toBe('text');
  return JSON.parse(result.content[0].text);
}

describe('listProductDocumentsTool', () => {
  it('不带 search 时 total 为文档总数', async () => {
    const payload = payloadOf(await callTool({ team_id, project_id }));

    expect(payload.total).toBe(documents.length);
    expect(payload.documents.map((doc: any) => doc.name)).toEqual(['交互文档', '护理培训与考核']);
    expect(mockedApi.listProductDocuments).toHaveBeenCalledWith({
      query: { team_id, project_id },
    });
  });

  it('result 缺失时不返回空列表，而是报接口结构异常', async () => {
    mockMissingPayload();
    const result = await callTool({ team_id, project_id });

    expect(result.isError).toBe(true);
    expect(result.content).toHaveLength(1);
    expect(result.content[0].text).toContain('接口未返回文档列表');
  });

  it('resources 不是数组时报告接口结构异常', async () => {
    mockedApi.listProductDocuments.mockResolvedValue({
      data: { code: 0, msg: 'success', result: { resources: null } },
    } as unknown as EnvelopeOfProductDocuments as never);

    const result = await callTool({ team_id, project_id });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('接口未返回文档资源列表');
  });

  it('update_time 合法时转 ISO，非法时保留原值', async () => {
    mockedApi.listProductDocuments.mockResolvedValue({
      data: {
        code: 0,
        msg: 'success',
        result: {
          resources: [
            { id: 'doc-1', name: '合法', type: 'pdf', update_time: '2026-01-02T03:04:05Z' },
            { id: 'doc-2', name: '非法', type: 'pdf', update_time: 'not-a-date' },
          ],
        },
      },
    } as unknown as EnvelopeOfProductDocuments as never);

    const payload = payloadOf(await callTool({ team_id, project_id }));

    expect(payload.documents[0].update_time).toBe('2026-01-02T03:04:05.000Z');
    expect(payload.documents[1].update_time).toBe('not-a-date');
  });

  it('search 只保留名称命中的文档，total 为过滤后的数量', async () => {
    const payload = payloadOf(await callTool({ team_id, project_id, search: '护理' }));

    expect(payload.total).toBe(1);
    expect(payload.documents.map((doc: any) => doc.name)).toEqual(['护理培训与考核']);
  });
});
