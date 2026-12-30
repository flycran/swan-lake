import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DesignComment, ImageCommentList } from '../../api';
import { deleteImageComment, getUserDetail, listImageComments } from '../../api/sdk.gen';
import { ApiBusinessError } from '../../lanhu/api/client-config';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({
  deleteImageComment: vi.fn(),
  getUserDetail: vi.fn(),
  listImageComments: vi.fn(),
}));

const mockedApi = vi.mocked({ deleteImageComment, getUserDetail, listImageComments });

const project_id = '11111111-1111-4111-8111-111111111111';
const image_id = '22222222-2222-4222-8222-222222222222';

const comment: DesignComment = {
  id: 'comment-1',
  content: '评论',
  create_time: 1,
  update_time: 1,
  position_x: 0,
  position_y: 0,
  replies: [],
  user: { id: 'u1', name: '张三', nickname: '张三', avatar: '', color: 'purple' },
  version: { version_id: 'version-1', version_info: '版本1' },
};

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
  mockedApi.listImageComments.mockResolvedValue({ data: commentsResult([comment]) } as never);
  mockedApi.getUserDetail.mockResolvedValue({
    data: { code: '00000', msg: 'success', result: { id: 'u1', name: '张三', nickname: '张三' } },
  } as never);
  mockedApi.deleteImageComment.mockResolvedValue({
    data: { code: '00000', msg: 'success' },
  } as never);
  client = await connectClient();
});

function callTool(args: Record<string, unknown>): Promise<any> {
  return client.callTool({ name: 'deleteImageComment', arguments: args });
}

describe('deleteImageCommentTool', () => {
  it('用 query 参数删除评论', async () => {
    const result = await callTool({ project_id, image_id, comment_id: 'comment-1' });

    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toEqual({ deleted: true, comment_id: 'comment-1' });
    expect(mockedApi.deleteImageComment).toHaveBeenCalledWith({
      throwOnError: true,
      query: { comment_id: 'comment-1', image_id, project_id, update_time: 1 },
    });
  });

  it('只能删除自己创建的评论', async () => {
    mockedApi.getUserDetail.mockResolvedValue({
      data: {
        code: '00000',
        msg: 'success',
        result: { id: 'someone-else', name: '李四', nickname: '李四' },
      },
    } as never);

    const result = await callTool({ project_id, image_id, comment_id: 'comment-1' });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('只能删除自己创建的评论');
    expect(mockedApi.deleteImageComment).not.toHaveBeenCalled();
  });

  it('评论不存在时报错且不调删除接口', async () => {
    const result = await callTool({ project_id, image_id, comment_id: 'missing' });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('评论不存在：missing');
    expect(mockedApi.deleteImageComment).not.toHaveBeenCalled();
  });

  it('接口返回 10012 时透出错误', async () => {
    mockedApi.deleteImageComment.mockRejectedValue(
      new ApiBusinessError('10012', 'Comment is empty or not allowed'),
    );

    const result = await callTool({ project_id, image_id, comment_id: 'comment-1' });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Comment is empty or not allowed');
  });
});
