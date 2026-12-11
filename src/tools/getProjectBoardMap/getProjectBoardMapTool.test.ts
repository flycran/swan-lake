import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CommentAnchor,
  EnvelopeOfCommentAnchorMulti,
  EnvelopeOfMultiInfo,
  EnvelopeOfProjectImages,
  EnvelopeOfSectors,
  ImageSummary,
} from '../../api';
import {
  getProjectMultiInfo,
  listCommentAnchors,
  listProjectImages,
  listProjectSectors,
} from '../../api';
import { createServer } from '../../server';

vi.mock('../../api', () => ({
  listProjectImages: vi.fn(),
  listProjectSectors: vi.fn(),
  getProjectMultiInfo: vi.fn(),
  listCommentAnchors: vi.fn(),
}));

const mockedApi = vi.mocked({
  listProjectImages,
  listProjectSectors,
  getProjectMultiInfo,
  listCommentAnchors,
});

const project_id = 'a86a31db-bea8-4b51-a83e-17fec430679f';

function image(
  name: string,
  x: number,
  y: number,
  width = 100,
  height = 100,
  id = name,
): ImageSummary {
  return {
    id,
    name,
    type: 'image',
    sub_type: '',
    url: `https://example.com/${id}.png`,
    latest_version: `version-${id}`,
    layout_data: '',
    position_x: x,
    position_y: y,
    width,
    height,
  };
}

const imagesEnvelope: EnvelopeOfProjectImages = {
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

const sectorsEnvelope: EnvelopeOfSectors = {
  code: '00000',
  msg: 'success',
  data: {
    sectors: [{ id: 'sector', name: '核心流程', images: ['image-a', 'image-b', 'image-c'] }],
  },
};

const linksEnvelope: EnvelopeOfMultiInfo = {
  code: '00000',
  msg: 'success',
  result: {
    images: [{ id: 'image-a', latest_version: 'version-a' }],
    links: [{ id: 'link-1', parent: 'image-a', son: 'image-b', explain: '' }],
  },
};

function commentAnchor(id: string, resourceType: 3 | 7): CommentAnchor {
  return {
    anchor_id: id,
    anchor_uuid: id,
    op_status: 1,
    op_time: 1,
    op_by: 'user',
    create_by: 'user',
    create_time: 1,
    update_time: 1,
    ext_data:
      resourceType === 3
        ? JSON.stringify({
            position: { x: 1, y: 2 },
            image_id: 'image-a',
            version_id: 'version-image-a',
            content_text: '间距不对',
          })
        : JSON.stringify({
            position: { x: 300, y: 200 },
            content_text: '补充流程',
          }),
    group_id: project_id,
    group_type: 7,
    resource_id: resourceType === 3 ? 'version-image-a' : project_id,
    resource_type: resourceType,
  };
}

const anchorsEnvelope: EnvelopeOfCommentAnchorMulti = {
  code: 0,
  msg: 'success',
  result: {
    anchors: [commentAnchor('anchor-image', 3), commentAnchor('anchor-loose', 7)],
    count: 2,
  },
};

function mockSuccess(): void {
  mockedApi.listProjectImages.mockResolvedValue({ data: imagesEnvelope } as never);
  mockedApi.listProjectSectors.mockResolvedValue({ data: sectorsEnvelope } as never);
  mockedApi.getProjectMultiInfo.mockResolvedValue({ data: linksEnvelope } as never);
  mockedApi.listCommentAnchors.mockResolvedValue({ data: anchorsEnvelope } as never);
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

function textOf(result: any): string {
  return result.content
    .filter((block: any) => block.type === 'text')
    .map((block: any) => block.text)
    .join('\n');
}

function callTool(args: Record<string, unknown>): Promise<any> {
  return client.callTool({ name: 'getProjectBoardMap', arguments: args });
}

describe('getProjectBoardMapTool', () => {
  it('默认输出分组接口分组、行顺序、连线与注释', async () => {
    const text = textOf(await callTool({ project_id }));

    expect(text).toContain('flowchart LR');
    expect(text).toContain('subgraph G0["核心流程"]');
    expect(text).toContain('subgraph G0["核心流程"]');
    expect(text).toContain('"01 · 登录页"');
    expect(text).toContain('"02 · 首页"');
    expect(text).toContain('"03 · 详情页"');
    expect(text).toContain('G0I0 --> G0I1');
    expect(text).toContain('💬 间距不对');
    expect(text).toContain('💬 补充流程');
    expect(mockedApi.listProjectImages).toHaveBeenCalledWith({
      query: {
        project_id,
        dds_status: '1',
        position: '1',
        show_cb_src: '1',
        comment: '1',
      },
    });
    expect(mockedApi.listProjectSectors).toHaveBeenCalledWith({ query: { project_id } });
    expect(mockedApi.getProjectMultiInfo).toHaveBeenCalledWith({
      query: { project_id, img_limit: '500', detach: '1', links: '1' },
    });
    expect(mockedApi.listCommentAnchors).toHaveBeenCalledWith({
      body: {
        resources: [
          {
            resource_id: project_id,
            resource_type: 7,
            group_id: project_id,
            group_type: 7,
          },
        ],
        per_page: 500,
        op_status: 1,
        page_num: 1,
      },
    });
  });

  it('sectors 未覆盖的 images 会输出为未分组', async () => {
    mockedApi.listProjectSectors.mockResolvedValue({
      data: {
        code: '00000',
        msg: 'success',
        data: {
          sectors: [{ id: 'sector', name: '核心流程', images: ['image-a'] }],
        },
      },
    } as never);

    const text = textOf(await callTool({ project_id }));
    expect(text).toContain('subgraph G1["未分组"]');
    expect(text).toContain('"01 · 首页"');
    expect(text).toContain('"02 · 详情页"');
  });

  it('visual 分支不读取分组接口，并可关闭附加信息', async () => {
    const text = textOf(
      await callTool({
        project_id,
        grouping: 'visual',
        gap: 5,
        include_links: false,
        include_annotations: false,
      }),
    );

    expect(text).toContain('subgraph G2["详情页"]');
    expect(mockedApi.listProjectSectors).not.toHaveBeenCalled();
    expect(mockedApi.getProjectMultiInfo).not.toHaveBeenCalled();
    expect(mockedApi.listCommentAnchors).not.toHaveBeenCalled();
  });

  it('附加接口失败时直接抛出异常', async () => {
    mockedApi.listCommentAnchors.mockRejectedValue(new Error('comment failed'));

    const result = await callTool({ project_id });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('comment failed');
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
