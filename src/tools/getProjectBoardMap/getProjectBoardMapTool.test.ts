import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CommentAnchor,
  CommentItem,
  EnvelopeOfCommentResourceMulti,
  EnvelopeOfMultiInfo,
  EnvelopeOfProjectImages,
  EnvelopeOfSectors,
  ImageSummary,
} from '../../api';
import {
  getProjectMultiInfo,
  getUserDetail,
  listCommentsByResources,
  listProjectImages,
  listProjectSectors,
  listProjectUsernames,
} from '../../api/sdk.gen';
import { ApiBusinessError } from '../../lanhu/api/client-config';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({
  listProjectImages: vi.fn(),
  getProjectMultiInfo: vi.fn(),
  getUserDetail: vi.fn(),
  listCommentsByResources: vi.fn(),
  listProjectSectors: vi.fn(),
  listProjectUsernames: vi.fn(),
}));

const mockedApi = vi.mocked({
  listProjectImages,
  getProjectMultiInfo,
  getUserDetail,
  listCommentsByResources,
  listProjectSectors,
  listProjectUsernames,
});

const project_id = 'a86a31db-bea8-4b51-a83e-17fec430679f';

function image(
  name: string,
  x: number,
  y: number,
  width = 100,
  height = 100,
  id = name,
  layout_data = '',
): ImageSummary {
  return {
    id,
    name,
    type: 'image',
    sub_type: '',
    url: `https://example.com/${id}.png`,
    latest_version: `version-${id}`,
    layout_data,
    position_x: x,
    position_y: y,
    width,
    height,
  };
}

function imagesWithTwoGroups(): ImageSummary[] {
  return [
    image('登录页', 0, 0, 100, 100, 'login'),
    image('首页', 110, 0, 100, 100, 'home'),
    image('详情', 5000, 0, 5000, 100, 'detail'),
    image('辅助', 10110, 0, 100, 100, 'aux'),
  ];
}

const imagesEnvelope: EnvelopeOfProjectImages = {
  code: '00000',
  msg: 'success',
  data: {
    id: project_id,
    name: '测试项目',
    images: imagesWithTwoGroups(),
  },
};

const sectorsEnvelope: EnvelopeOfSectors = {
  code: '00000',
  msg: 'success',
  data: {
    sectors: [
      {
        id: 'sector-permission',
        name: '权限管理',
        images: ['home'],
      },
    ],
  },
};

const linksEnvelope: EnvelopeOfMultiInfo = {
  code: '00000',
  msg: 'success',
  result: {
    images: [],
    links: [
      { id: 'link-internal', parent: 'login', son: 'home', explain: '' },
      { id: 'link-cross', parent: 'login', son: 'detail', explain: '' },
    ],
  },
};

function commentAnchor(input: { id: string; imageId: string }): CommentAnchor {
  return {
    anchor_id: input.id,
    anchor_uuid: input.id,
    op_status: 1,
    op_time: 1,
    op_by: 'user-id',
    create_by: 'user-id',
    create_time: 1,
    update_time: 1,
    ext_data: JSON.stringify({
      position: { x: 12, y: 34 },
      image_id: input.imageId,
      version_id: 'version-image',
      comment_id: `comment-${input.imageId}`,
      user: '张三',
      content_text: '创建时的正文快照',
    }),
    group_id: project_id,
    group_type: 7,
    resource_id: 'version-image',
    resource_type: 3,
  };
}

function commentItem(input: {
  id: string;
  anchorId: string;
  content: string;
  type?: number;
  parentId?: string;
  createBy?: string;
}): CommentItem {
  return {
    comment_id: input.id,
    type: input.type ?? 1,
    anchor_id: input.anchorId,
    ...(input.parentId ? { parent_id: input.parentId } : {}),
    comment_text: input.content,
    at_list: [],
    create_by: input.createBy ?? 'user-id',
    create_time: 1,
    update_time: 1,
    ext_data: '',
  };
}

function looseAnchor(): CommentAnchor {
  return {
    anchor_id: 'anchor-loose',
    anchor_uuid: 'anchor-loose',
    op_status: 1,
    op_time: 1,
    op_by: 'user-id',
    create_by: 'user-id',
    create_time: 1,
    update_time: 1,
    ext_data: JSON.stringify({
      position: { x: 1, y: 2 },
      content_text: '游离评论',
    }),
    group_id: project_id,
    group_type: 7,
    resource_id: project_id,
    resource_type: 7,
  };
}

const commentsEnvelope: EnvelopeOfCommentResourceMulti = {
  code: 0,
  msg: 'success',
  result: {
    anchors: [
      commentAnchor({ id: 'anchor-login', imageId: 'login' }),
      commentAnchor({ id: 'anchor-detail', imageId: 'detail' }),
      looseAnchor(),
    ],
    comments: [
      commentItem({
        id: 'comment-login',
        anchorId: 'anchor-login',
        content:
          '<p><span data-type="mention" class="lh-comment-mention" data-id="3f2504e0-4f89-41d3-9a0c-0305e82c3301" data-label="Flycran">@Flycran</span>间距不对</p>',
      }),
      commentItem({
        id: 'reply-login',
        anchorId: 'anchor-login',
        parentId: 'comment-login',
        type: 2,
        content: '<p>已修改</p>',
        createBy: 'user-2',
      }),
      commentItem({
        id: 'comment-detail',
        anchorId: 'anchor-detail',
        content: '<p>详情评论</p>',
      }),
      commentItem({ id: 'comment-loose', anchorId: 'anchor-loose', content: '<p>游离评论</p>' }),
    ],
    count: 3,
  },
};

function mockSuccess(): void {
  mockedApi.listProjectImages.mockResolvedValue({ data: imagesEnvelope } as never);
  mockedApi.getProjectMultiInfo.mockResolvedValue({ data: linksEnvelope } as never);
  mockedApi.listCommentsByResources.mockResolvedValue({ data: commentsEnvelope } as never);
  mockedApi.getUserDetail.mockResolvedValue({
    data: {
      code: '00000',
      msg: 'success',
      result: { id: 'user-id', name: '张三.星宿', nickname: '张三.星宿' },
    },
  } as never);
  mockedApi.listProjectUsernames.mockResolvedValue({
    data: {
      result: [
        { id: 'user-id', username: '张三.星宿', nickname: '张三' },
        { id: 'user-2', username: '李四.太白', nickname: '李四' },
      ],
    },
  } as never);
  mockedApi.listProjectSectors.mockResolvedValue({ data: sectorsEnvelope } as never);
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
  it('连线和评论各自单次请求，并移除固定 500 上限', async () => {
    const text = textOf(await callTool({ project_id }));

    expect(mockedApi.getProjectMultiInfo).toHaveBeenCalledTimes(1);
    expect(mockedApi.getProjectMultiInfo).toHaveBeenCalledWith(
      expect.objectContaining({ query: { project_id, detach: '1', links: '1' } }),
    );
    expect(mockedApi.listCommentsByResources).toHaveBeenCalledTimes(1);
    expect(mockedApi.listCommentsByResources).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          resources: [
            {
              resource_id: project_id,
              resource_type: 7,
              group_id: project_id,
              group_type: 7,
            },
          ],
          per_page: Number.MAX_SAFE_INTEGER,
          page_num: 1,
        },
      }),
    );
    expect(text).toContain('- from: login to: detail');
    expect(text).toContain('间距不对');
  });

  it('输出分组、行、Links 和画板评论', async () => {
    const text = textOf(await callTool({ project_id }));

    expect(text).toContain('# 分组');
    expect(text).toContain('## G1');
    expect(text).toContain('## G2');
    expect(text).toContain('Row 0:');
    expect(text).toContain('{"name":"登录页","id":"login","x":0,"y":0,"width":100,"height":100}');
    expect(text).toContain('## Links');
    expect(text).toContain('- from: login to: home');
    expect(text).toContain('- from: login to: detail');
    expect(text).toContain('## Comment:');
    expect(text).toContain('image: login');
    expect(text).toContain(
      '{"id":"comment-login","name":"张三","content":"@[Flycran](3f2504e0-4f89-41d3-9a0c-0305e82c3301)间距不对","date":"1970-01-01T00:00:01.000Z","from_self":true,"x":12,"y":34,"replies":[{"id":"reply-login","name":"李四","content":"已修改","date":"1970-01-01T00:00:01.000Z","from_self":false}]}',
    );
    expect(text).toContain('image: detail');
    expect(text).toContain(
      '{"id":"comment-detail","name":"张三","content":"详情评论","date":"1970-01-01T00:00:01.000Z","from_self":true,"x":12,"y":34}',
    );
    expect(text).not.toContain('创建时的正文快照');
    expect(text).not.toContain('游离评论');
    expect(mockedApi.listProjectImages).toHaveBeenCalledWith(
      expect.objectContaining({
        query: {
          project_id,
          dds_status: '1',
          position: '1',
          show_cb_src: '1',
          comment: '1',
        },
      }),
    );
  });

  it('在总看板行中给支持设计图转代码的画板添加 codegen 标志', async () => {
    mockedApi.listProjectImages.mockResolvedValue({
      data: {
        code: '00000',
        msg: 'success',
        data: {
          id: project_id,
          name: '测试项目',
          images: imagesWithTwoGroups().map((item, index) =>
            index === 0 ? { ...item, dds_jump_status: 1 } : item,
          ),
        },
      },
    } as never);

    const text = textOf(await callTool({ project_id }));

    expect(text).toContain(
      '{"name":"登录页","id":"login","x":0,"y":0,"width":100,"height":100,"codegen":true}',
    );
    expect(text).not.toContain(
      '{"name":"首页","id":"home","x":110,"y":0,"width":100,"height":100,"codegen"',
    );
  });

  it('可以关闭连线和评论', async () => {
    const text = textOf(
      await callTool({ project_id, include_links: false, include_annotations: false }),
    );

    expect(text).toContain('## G1');
    expect(text).not.toContain('## Links');
    expect(text).not.toContain('## Comment:');
    expect(mockedApi.getProjectMultiInfo).not.toHaveBeenCalled();
    expect(mockedApi.listCommentsByResources).not.toHaveBeenCalled();
    expect(mockedApi.getUserDetail).not.toHaveBeenCalled();
    expect(mockedApi.listProjectUsernames).not.toHaveBeenCalled();
  });

  it('搜索命中的一个 image 时保留整个组，并在附近列出未命中组', async () => {
    const text = textOf(await callTool({ project_id, search: '详情' }));

    expect(text).toContain('## G2');
    expect(text).not.toContain('## G1');
    expect(text).toContain('{"name":"辅助","id":"aux","x":10110,"y":0,"width":100,"height":100}');
    expect(text).toContain('### 附近');
    expect(text).toContain('"name":"G1"');
    expect(text).toContain('"distance":');
    expect(text).toContain('"images":["登录页","首页"]');
    expect(text).toContain('- from: login to: detail');
    expect(text).not.toContain('- from: login to: home');
  });

  it('sector 名称命中时保留 sector 内全部 images 所在的组', async () => {
    const text = textOf(await callTool({ project_id, search: '权限' }));

    expect(text).toContain('## G1');
    expect(text).not.toContain('## G2');
    expect(text).toContain('{"name":"首页","id":"home","x":110,"y":0,"width":100,"height":100}');
    expect(mockedApi.listProjectSectors).toHaveBeenCalledWith(
      expect.objectContaining({ query: { project_id } }),
    );
  });

  it('image_id 和组编号精确筛选', async () => {
    const byImage = textOf(await callTool({ project_id, image_id: 'detail' }));
    expect(byImage).toContain('## G2');
    expect(byImage).not.toContain('## G1');

    const byGroup = textOf(await callTool({ project_id, group: 'G1' }));
    expect(byGroup).toContain('## G1');
    expect(byGroup).not.toContain('## G2');
  });

  it('显式网格里的空格子输出 empty', async () => {
    mockedApi.listProjectImages.mockResolvedValue({
      data: {
        ...imagesEnvelope,
        data: {
          ...imagesEnvelope.data,
          images: [
            image('左上', 0, 0, 100, 100, 'top-left'),
            image('右上', 150, 0, 100, 100, 'top-right'),
            image('左下', 0, 150, 100, 100, 'bottom-left'),
          ],
        },
      },
    } as never);

    const text = textOf(await callTool({ project_id }));
    expect(text).toContain('2. empty');
  });

  it('组编号不存在时返回错误', async () => {
    const result = await callTool({ project_id, group: 'G999' });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('组不存在：G999');
  });

  it('附加接口失败时直接抛出异常', async () => {
    mockedApi.listCommentsByResources.mockRejectedValue(new Error('comment failed'));
    const result = await callTool({ project_id });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('comment failed');
  });

  it('当前用户查询失败时直接报错', async () => {
    mockedApi.getUserDetail.mockRejectedValue(new Error('user failed'));

    const result = await callTool({ project_id });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('user failed');
  });

  it('项目成员查询失败时降级，不影响看板主输出', async () => {
    mockedApi.listProjectUsernames.mockRejectedValue(new Error('names failed'));

    const result = await callTool({ project_id });

    expect(result.isError).toBeUndefined();
    const text = textOf(result);
    expect(text).toContain('## G1');
    expect(text).toContain('## Comment:');
    expect(text).toContain('"name":"张三"');
    expect(text).toContain('"from_self":true');
  });

  it('业务码非 00000 时报错，正文为 msg', async () => {
    mockedApi.listProjectImages.mockRejectedValue(new ApiBusinessError('10009', '画板不存在'));

    const result = await callTool({ project_id });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe('# 工具执行异常\n\n画板不存在');
  });
});
