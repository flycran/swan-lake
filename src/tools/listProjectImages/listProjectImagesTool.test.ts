import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import projectImages from '../../../mocks/project_images.json';
import type { EnvelopeOfProjectImages } from '../../api';
import { listProjectImages, listProjectSectors } from '../../api/sdk.gen';
import { ApiBusinessError } from '../../lanhu/api/client-config';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({
  listProjectImages: vi.fn(),
  listProjectSectors: vi.fn(),
}));

const mockedApi = vi.mocked({ listProjectImages, listProjectSectors });

/** mock 数据的完整输出，不含分页裁剪 */
const allImages = projectImages.data.images.map((e) => ({
  name: e.name,
  id: e.id,
  url: e.url,
  width: e.width,
  height: e.height,
  update_time: e.update_time,
}));

function mockSuccess(): void {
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
  return client.callTool({ name: 'listProjectImages', arguments: args });
}

function payloadOf(result: any): any {
  expect(result.content).toHaveLength(1);
  expect(result.content[0].type).toBe('text');
  return JSON.parse(result.content[0].text);
}

describe('listProjectImagesTool', () => {
  it('返回项目名、画板总数与全量画板字段', async () => {
    const payload = payloadOf(await callTool({ project_id: projectImages.data.id }));

    expect(payload.name).toBe('swan-lake');
    expect(payload.total).toBe(projectImages.data.images.length);
    expect(payload.images).toEqual(allImages);
    expect(mockedApi.listProjectImages).toHaveBeenCalledWith(
      expect.objectContaining({ query: { project_id: projectImages.data.id, dds_status: '1' } }),
    );
  });

  it('给支持设计图转代码的画板添加 codegen 标志', async () => {
    mockedApi.listProjectImages.mockResolvedValue({
      data: {
        ...projectImages,
        data: {
          ...projectImages.data,
          images: projectImages.data.images.map((item, index) =>
            index === 0 ? { ...item, dds_jump_status: 1 } : item,
          ),
        },
      },
    } as never);

    const payload = payloadOf(await callTool({ project_id: projectImages.data.id }));

    expect(payload.images[0].codegen).toBe(true);
    expect(payload.images[1].codegen).toBeUndefined();
  });

  it('过滤文字卡片和链接卡片，只返回设计画板', async () => {
    mockedApi.listProjectImages.mockResolvedValue({
      data: {
        ...projectImages,
        data: {
          ...projectImages.data,
          images: projectImages.data.images.map((item, index) => {
            if (index === 0) return { ...item, type: 'card' };
            if (index === 1) return { ...item, sub_type: 'card_link' };
            return item;
          }),
        },
      },
    } as never);

    const payload = payloadOf(await callTool({ project_id: projectImages.data.id }));

    expect(payload.total).toBe(projectImages.data.images.length - 2);
    expect(payload.images.map((e: any) => e.id)).toEqual(
      projectImages.data.images.slice(2).map((e) => e.id),
    );
  });

  it('按 limit/offset 分页', async () => {
    const payload = payloadOf(
      await callTool({
        project_id: projectImages.data.id,
        limit: 2,
        offset: 1,
      }),
    );

    expect(payload.total).toBe(projectImages.data.images.length);
    expect(payload.images).toEqual(allImages.slice(1, 3));
  });

  it('search 只保留名称命中的画板，total 为过滤后的数量', async () => {
    const payload = payloadOf(
      await callTool({
        project_id: projectImages.data.id,
        search: 'Typography',
      }),
    );

    expect(payload.total).toBe(2);
    expect(payload.images.map((e: any) => e.name)).toEqual([
      'Typography (desktop)',
      'Typography (mobile)',
    ]);
  });

  it('search 无命中时返回空数组', async () => {
    const payload = payloadOf(
      await callTool({
        project_id: projectImages.data.id,
        search: '不存在的名字',
      }),
    );

    expect(payload.images).toEqual([]);
  });

  it('sector_id 只返回分组内画板', async () => {
    const sectorId = '00000000-0000-4000-8000-000000000010';
    const ids = projectImages.data.images.slice(0, 2).map((image) => image.id);
    mockedApi.listProjectSectors.mockResolvedValue({
      data: {
        code: 0,
        msg: 'success',
        data: { sectors: [{ id: sectorId, images: ids }] },
      },
    } as never);

    const payload = payloadOf(
      await callTool({ project_id: projectImages.data.id, sector_id: sectorId }),
    );

    expect(payload.images.map((image: any) => image.id)).toEqual(ids);
    expect(mockedApi.listProjectSectors).toHaveBeenCalledWith(
      expect.objectContaining({ query: { project_id: projectImages.data.id } }),
    );
  });

  it('sector_id 不存在时报错', async () => {
    mockedApi.listProjectSectors.mockResolvedValue({
      data: { code: 0, msg: 'success', data: { sectors: [] } },
    } as never);

    const result = await callTool({
      project_id: projectImages.data.id,
      sector_id: '00000000-0000-4000-8000-000000000010',
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('分组不存在');
  });

  it('text_offset 跳过开头的字符且不再返回 JSON 结构', async () => {
    const full = payloadOf(await callTool({ project_id: projectImages.data.id }));
    const raw = JSON.stringify(full);
    const truncated = await callTool({
      project_id: projectImages.data.id,
      team_id: projectImages.data.id,
      text_offset: 10,
    });

    expect(truncated.content[0].text).toBe(raw.slice(10));
  });

  it('业务码非 00000 时报错，正文为 msg', async () => {
    mockedApi.listProjectImages.mockRejectedValue(new ApiBusinessError('10009', '画板不存在'));

    const result = await callTool({
      project_id: projectImages.data.id,
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe('# 工具执行异常\n\n画板不存在');
  });

  it('请求错误时返回错误文本', async () => {
    mockedApi.listProjectImages.mockRejectedValue(new Error('boom'));

    const result = await callTool({
      project_id: projectImages.data.id,
    });
    expect(result.content[0].text).toContain('boom');
  });
});
