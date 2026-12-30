import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DesignComment, ImageCommentList } from '../../api';
import { getUserDetail, listImageComments, updateImageComment } from '../../api/sdk.gen';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({
  getUserDetail: vi.fn(),
  listImageComments: vi.fn(),
  updateImageComment: vi.fn(),
}));

const mockedApi = vi.mocked({ getUserDetail, listImageComments, updateImageComment });

const project_id = '11111111-1111-4111-8111-111111111111';
const image_id = '22222222-2222-4222-8222-222222222222';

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

const rootComment = designComment({
  id: 'comment-root',
  content: '画板内评论',
  position_x: 0.4,
  position_y: 0.3,
  scale_x: 0,
  scale_y: 0,
  width: 0,
  height: 0,
  page_id: '',
  replies: [designComment({ id: 'comment-reply', content: '画板内回复' })],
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
  mockedApi.listImageComments.mockResolvedValue({ data: commentsResult([rootComment]) } as never);
  mockedApi.getUserDetail.mockResolvedValue({
    data: { code: '00000', msg: 'success', result: { id: 'u1', name: '张三', nickname: '张三' } },
  } as never);
  mockedApi.updateImageComment.mockResolvedValue({
    data: { code: '00000', msg: 'success' },
  } as never);
  client = await connectClient();
});

function callTool(args: Record<string, unknown>): Promise<any> {
  return client.callTool({ name: 'updateImageComment', arguments: args });
}

describe('updateImageCommentTool', () => {
  it('编辑根评论：带上原位置/尺寸字段与归一化后的正文', async () => {
    const result = await callTool({
      project_id,
      image_id,
      comment_id: 'comment-root',
      content: '请 @[Flycran](3f2504e0-4f89-41d3-9a0c-0305e82c3301) 确认',
    });

    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toEqual({ comment_id: 'comment-root' });
    expect(mockedApi.updateImageComment).toHaveBeenCalledWith({
      throwOnError: true,
      body: {
        project_id,
        comment_id: 'comment-root',
        content: '请 @Flycran 确认',
        content_rich_text:
          '请 <span contenteditable="false" lh-user-id="3f2504e0-4f89-41d3-9a0c-0305e82c3301">@Flycran</span> 确认',
        users_id: ['3f2504e0-4f89-41d3-9a0c-0305e82c3301'],
        position_x: 0.4,
        position_y: 0.3,
        scale_x: 0,
        scale_y: 0,
        width: 0,
        height: 0,
        page_id: '',
        update_time: 1,
      },
    });
  });

  it('编辑回复：只传正文相关字段', async () => {
    await callTool({ project_id, image_id, comment_id: 'comment-reply', content: '新回复' });

    const body = mockedApi.updateImageComment.mock.calls[0]?.[0]?.body as any;
    expect(body).toEqual({
      project_id,
      comment_id: 'comment-reply',
      content: '新回复',
      content_rich_text: '新回复',
      users_id: [],
      update_time: 1,
    });
  });

  it('评论不存在时报错且不调更新接口', async () => {
    const result = await callTool({
      project_id,
      image_id,
      comment_id: 'missing',
      content: 'x',
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('评论不存在：missing');
    expect(mockedApi.updateImageComment).not.toHaveBeenCalled();
  });

  it('只能修改自己创建的评论', async () => {
    mockedApi.getUserDetail.mockResolvedValue({
      data: {
        code: '00000',
        msg: 'success',
        result: { id: 'someone-else', name: '李四', nickname: '李四' },
      },
    } as never);

    const result = await callTool({
      project_id,
      image_id,
      comment_id: 'comment-root',
      content: 'x',
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('只能修改自己创建的评论');
    expect(mockedApi.updateImageComment).not.toHaveBeenCalled();
  });
});
