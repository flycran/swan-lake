import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnvelopeOfProjectImages, ImageSummary } from '../../api';
import { listProjectImages } from '../../api';
import { createServer } from '../../server';

vi.mock('../../api', () => ({
  listProjectImages: vi.fn(),
}));

const mockedApi = vi.mocked({ listProjectImages });

const project_id = 'a86a31db-bea8-4b51-a83e-17fec430679f';

function image(
  name: string,
  x: number,
  y: number,
  width = 100,
  height = 100,
  id = name,
): ImageSummary {
  return { id, name, position_x: x, position_y: y, width, height };
}

const envelope: EnvelopeOfProjectImages = {
  code: '00000',
  msg: 'success',
  data: {
    id: project_id,
    name: '测试项目',
    images: [
      image('登录页', 0, 0, 100, 100, 'image-a'),
      image('首页', 110, 0, 100, 100, 'image-b'),
      image('详情页', 0, 120, 100, 100, 'image-c'),
    ],
  },
};

function mockSuccess(): void {
  mockedApi.listProjectImages.mockResolvedValue({ data: envelope } as never);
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
  return client.callTool({ name: 'getProjectBoardMap', arguments: args });
}

function textOf(result: any): string {
  return result.content
    .filter((block: any) => block.type === 'text')
    .map((block: any) => block.text)
    .join('\n');
}

describe('getProjectBoardMapTool', () => {
  it('输出区域、行与画板顺序', async () => {
    const text = textOf(await callTool({ project_id }));

    expect(text).toContain('# 项目总看板 · 「测试项目」');
    expect(text).toContain('3 个画板｜1 个区域｜1 个邻近组');
    expect(text).toContain('行 1（y=0）：「登录页」 (image-a) → 「首页」 (image-b)');
    expect(text).toContain('行 2（y=120）：「详情页」 (image-c)');
    expect(mockedApi.listProjectImages).toHaveBeenCalledWith({
      query: { project_id },
    });
  });

  it('search 命中画板时返回整个区域', async () => {
    const text = textOf(await callTool({ project_id, search: '登录' }));

    expect(text).toContain('「登录页」');
    expect(text).toContain('「首页」');
    expect(text).toContain('「详情页」');
  });

  it('gap/tight_gap 影响聚类', async () => {
    const text = textOf(await callTool({ project_id, gap: 5, tight_gap: 2 }));

    expect(text).toContain('3 个区域');
  });

  it('业务码非 00000 时报错，正文为 msg', async () => {
    mockedApi.listProjectImages.mockResolvedValue({
      data: { code: '10009', msg: '画板不存在' },
    } as never);

    const result = await callTool({ project_id });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe('# 工具执行异常\n\n画板不存在');
  });

  it('请求错误时返回错误文本', async () => {
    mockedApi.listProjectImages.mockResolvedValue({ error: new Error('boom') } as never);

    const result = await callTool({ project_id });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('boom');
  });
});
