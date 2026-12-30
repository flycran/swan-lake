import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import projectImages from '../../../mocks/project_images.json';
import projectSectors from '../../../mocks/project_sectors.json';
import type { EnvelopeOfProjectImages, EnvelopeOfSectors } from '../../api';
import { listProjectImages, listProjectSectors } from '../../api/sdk.gen';
import { ApiBusinessError } from '../../lanhu/api/client-config';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({
  listProjectImages: vi.fn(),
  listProjectSectors: vi.fn(),
}));

const mockedApi = vi.mocked({ listProjectImages, listProjectSectors });

const project_id = projectImages.data.id;

/** mock 数据的完整输出，不含分页裁剪 */
const allSectors = projectSectors.data.sectors.map((e) => ({
  name: e.name,
  id: e.id,
  images_ids: e.images,
}));

/** 与 listProjectImages 输出一致的画板摘要字段 */
const allImages = projectImages.data.images.map((e) => ({
  name: e.name,
  id: e.id,
  url: e.url,
  width: e.width,
  height: e.height,
  update_time: e.update_time,
}));

function mockSuccess(): void {
  mockedApi.listProjectSectors.mockResolvedValue({
    data: projectSectors as unknown as EnvelopeOfSectors,
  } as never);
  mockedApi.listProjectImages.mockResolvedValue({
    data: projectImages as unknown as EnvelopeOfProjectImages,
  } as never);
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
  return client.callTool({ name: 'listProjectSectors', arguments: args });
}

function payloadOf(result: any): any {
  expect(result.content).toHaveLength(1);
  expect(result.content[0].type).toBe('text');
  return JSON.parse(result.content[0].text);
}

describe('listProjectSectorsTool', () => {
  it('返回分组名、id 与 images_ids，total 为分组总数', async () => {
    const payload = payloadOf(await callTool({ project_id }));

    expect(payload.total).toBe(projectSectors.data.sectors.length);
    expect(payload.sectors).toEqual(allSectors);
    expect(mockedApi.listProjectSectors).toHaveBeenCalledWith(
      expect.objectContaining({ query: { project_id } }),
    );
    expect(mockedApi.listProjectImages).not.toHaveBeenCalled();
  });

  it('按 limit/offset 分页', async () => {
    const payload = payloadOf(await callTool({ project_id, limit: 1, offset: 0 }));

    expect(payload.total).toBe(projectSectors.data.sectors.length);
    expect(payload.sectors).toEqual(allSectors.slice(0, 1));
  });

  it('search 只保留名称命中的分组，total 为过滤后的数量', async () => {
    const payload = payloadOf(await callTool({ project_id, search: 'Typography' }));

    expect(payload.total).toBe(1);
    expect(payload.sectors.map((e: any) => e.name)).toEqual(['Typography']);

    const missed = payloadOf(await callTool({ project_id, search: '不存在的名字' }));
    expect(missed.total).toBe(0);
    expect(missed.sectors).toEqual([]);
  });

  it('expand_images 启用时 images_ids 展开为 images 详情', async () => {
    const payload = payloadOf(await callTool({ project_id, expand_images: true }));
    const typography = projectSectors.data.sectors[0]!;

    expect(payload.sectors).toEqual([
      {
        name: typography.name,
        id: typography.id,
        images: allImages.filter((e) => typography.images.includes(e.id)),
      },
    ]);
    expect(mockedApi.listProjectImages).toHaveBeenCalledWith(
      expect.objectContaining({ query: { project_id } }),
    );
  });

  it('expand_images 启用但画板列表请求错误时返回错误文本', async () => {
    mockedApi.listProjectImages.mockRejectedValue(new Error('boom'));

    const result = await callTool({ project_id, expand_images: true });
    expect(result.content[0].text).toContain('boom');
  });

  it('业务码非 00000 时报错，正文为 msg', async () => {
    mockedApi.listProjectSectors.mockRejectedValue(new ApiBusinessError('10009', '画板不存在'));

    const result = await callTool({ project_id });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe('# 工具执行异常\n\n画板不存在');
  });

  it('请求错误时返回错误文本', async () => {
    mockedApi.listProjectSectors.mockRejectedValue(new Error('boom'));

    const result = await callTool({ project_id });
    expect(result.content[0].text).toContain('boom');
  });

  it('text_offset 跳过开头的字符且不再返回 JSON 结构', async () => {
    const full = payloadOf(await callTool({ project_id }));
    const raw = JSON.stringify(full);
    const truncated = await callTool({ project_id, text_offset: 10 });

    expect(truncated.content[0].text).toBe(raw.slice(10));
  });
});
