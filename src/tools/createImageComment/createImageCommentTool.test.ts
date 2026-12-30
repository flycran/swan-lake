import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DesignComment, EnvelopeOfProjectImages, ImageCommentList } from '../../api';
import { createImageComment, listImageComments, listProjectImages } from '../../api/sdk.gen';
import { loadDesignTree } from '../../lanhu/design/load';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({
  createImageComment: vi.fn(),
  listImageComments: vi.fn(),
  listProjectImages: vi.fn(),
}));

vi.mock('../../lanhu/design/load', () => ({ loadDesignTree: vi.fn() }));

const mockedApi = vi.mocked({ createImageComment, listImageComments, listProjectImages });

const project_id = '11111111-1111-4111-8111-111111111111';
const image_id = '22222222-2222-4222-8222-222222222222';

const imagesEnvelope: EnvelopeOfProjectImages = {
  code: '00000',
  msg: 'success',
  data: {
    id: project_id,
    name: '测试项目',
    images: [
      {
        id: image_id,
        name: '登录页',
        type: 'image',
        sub_type: '',
        url: '',
        latest_version: 'version-1',
        layout_data: '',
        position_x: 0,
        position_y: 0,
        width: 100,
        height: 50,
      },
    ],
  },
};

const designComment = (props: Partial<DesignComment> & { id: string }): DesignComment => ({
  content: '评论',
  create_time: 1,
  update_time: 1,
  position_x: 0,
  position_y: 0,
  replies: [],
  user: { id: 'u1', name: '张三', nickname: '张三', avatar: '', color: 'purple' },
  version: { version_id: 'version-1', version_info: '版本1' },
  ...props,
});

function commentsResult(comments: DesignComment[]): ImageCommentList {
  return {
    has_comment: comments.length > 0,
    has_next: false,
    total: comments.length,
    result: comments,
  };
}

async function connectClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer({ writable: true });
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

let client: Client;

beforeEach(async () => {
  vi.clearAllMocks();
  mockedApi.listProjectImages.mockResolvedValue({ data: imagesEnvelope } as never);
  mockedApi.listImageComments.mockResolvedValue({ data: commentsResult([]) } as never);
  vi.mocked(loadDesignTree).mockResolvedValue({
    tree: { width: 1440, height: 1160, children: [] },
  } as never);
  mockedApi.createImageComment.mockImplementation((async (options: any) => {
    const created = designComment({ id: options.body.comment_id });
    const result = options.body.reply_id
      ? [designComment({ id: options.body.reply_id, replies: [created] })]
      : [created];
    return { data: { result } };
  }) as never);
  client = await connectClient();
});

function callTool(args: Record<string, unknown>): Promise<any> {
  return client.callTool({ name: 'createImageComment', arguments: args });
}

describe('createImageCommentTool', () => {
  it('新建根评论：换算 position_x/y 并生成提及 span 和 users_id', async () => {
    const result = await callTool({
      project_id,
      image_id,
      x: 50,
      y: 25,
      content: '请 @[Flycran](3f2504e0-4f89-41d3-9a0c-0305e82c3301) 看下',
    });

    expect(result.isError).toBeUndefined();
    const payload = JSON.parse(result.content[0].text);
    expect(payload.comment_id).toMatch(/^[0-9a-f-]{36}$/);

    expect(mockedApi.createImageComment).toHaveBeenCalledWith({
      throwOnError: true,
      body: {
        comment_id: payload.comment_id,
        image_id,
        project_id,
        p_name: '测试项目',
        version_id: 'version-1',
        content: '请 @Flycran 看下',
        content_rich_text:
          '请 <span contenteditable="false" lh-user-id="3f2504e0-4f89-41d3-9a0c-0305e82c3301">@Flycran</span> 看下',
        users_id: ['3f2504e0-4f89-41d3-9a0c-0305e82c3301'],
        position_x: 0.5,
        position_y: 0.5,
        scale_x: 0,
        scale_y: 0,
        width: 0,
        height: 0,
      },
    });
  });

  it('回复根评论：用 reply_id 且不带位置字段', async () => {
    mockedApi.listImageComments.mockResolvedValue({
      data: commentsResult([designComment({ id: 'comment-root' })]),
    } as never);

    const result = await callTool({
      project_id,
      image_id,
      reply_to: 'comment-root',
      content: '回复',
    });

    expect(result.isError).toBeUndefined();
    const payload = JSON.parse(result.content[0].text);
    expect(mockedApi.createImageComment).toHaveBeenCalledWith({
      throwOnError: true,
      body: {
        comment_id: payload.comment_id,
        image_id,
        project_id,
        reply_id: 'comment-root',
        p_name: '测试项目',
        version_id: 'version-1',
        content: '回复',
        content_rich_text: '回复',
        users_id: [],
        update_time: 1,
      },
    });
  });

  it('不支持回复的回复、回复与坐标不能混用、缺少坐标时报错', async () => {
    mockedApi.listImageComments.mockResolvedValue({
      data: commentsResult([
        designComment({
          id: 'comment-root',
          replies: [designComment({ id: 'comment-reply', content: '回复' })],
        }),
      ]),
    } as never);

    const toReply = await callTool({
      project_id,
      image_id,
      reply_to: 'comment-reply',
      content: 'x',
    });
    expect(toReply.isError).toBe(true);
    expect(toReply.content[0].text).toContain('不支持回复的回复');

    const mixed = await callTool({
      project_id,
      image_id,
      reply_to: 'comment-root',
      x: 10,
      y: 10,
      content: 'x',
    });
    expect(mixed.isError).toBe(true);
    expect(mixed.content[0].text).toContain('回复评论不需要 lid / x / y');

    const missing = await callTool({ project_id, image_id, content: 'x' });
    expect(missing.isError).toBe(true);
    expect(missing.content[0].text).toContain('新建评论需要 lid（图层右上角），或 x、y');
  });

  it('传 lid：按该图层的右上角换算 position_x / position_y', async () => {
    vi.mocked(loadDesignTree).mockResolvedValue({
      tree: {
        id: 'root',
        left: 0,
        top: 0,
        width: 1440,
        height: 1160,
        children: [{ id: 'layer-1', left: 100, top: 200, width: 300, height: 80, children: [] }],
      },
    } as never);

    const result = await callTool({ project_id, image_id, lid: 'layer-1', content: '挂在图层上' });

    expect(result.isError).toBeUndefined();
    expect(mockedApi.createImageComment).toHaveBeenCalledWith({
      throwOnError: true,
      body: expect.objectContaining({
        position_x: 400 / 1440,
        position_y: 200 / 1160,
      }),
    });
  });

  it('lid 与 x / y 不能混用，未知 lid 报错', async () => {
    const mixed = await callTool({
      project_id,
      image_id,
      lid: 'layer-1',
      x: 1,
      y: 1,
      content: 'x',
    });
    expect(mixed.isError).toBe(true);
    expect(mixed.content[0].text).toContain('传了 lid 就不需要 x / y');

    const unknown = await callTool({ project_id, image_id, lid: 'no-such-layer', content: 'x' });
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0].text).toContain('图层不存在：no-such-layer');
  });

  it('坐标越界或画板不存在时报错', async () => {
    const outOfRange = await callTool({ project_id, image_id, x: 999, y: 10, content: 'x' });
    expect(outOfRange.isError).toBe(true);
    expect(outOfRange.content[0].text).toContain('不在画板');
    expect(outOfRange.content[0].text).toContain('卡片逻辑尺寸 100×50');
    expect(outOfRange.content[0].text).toContain('设计坐标 1440×1160');

    const missingImage = await callTool({
      project_id,
      image_id: '33333333-3333-4333-8333-333333333333',
      x: 10,
      y: 10,
      content: 'x',
    });
    expect(missingImage.isError).toBe(true);
    expect(missingImage.content[0].text).toContain('画板不存在');
  });
});
