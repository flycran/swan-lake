import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CommentAnchor,
  CommentItem,
  EnvelopeOfCommentResourceMulti,
  EnvelopeOfCommentUpdated,
} from '../../api';
import { getUserDetail, listCommentsByResources, updateComment } from '../../api/sdk.gen';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({
  getUserDetail: vi.fn(),
  listCommentsByResources: vi.fn(),
  updateComment: vi.fn(),
}));

const mockedApi = vi.mocked({ getUserDetail, listCommentsByResources, updateComment });

const project_id = '11111111-1111-4111-8111-111111111111';

const anchor: CommentAnchor = {
  anchor_id: 'anchor-1',
  anchor_uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  op_status: 1,
  op_time: 1,
  op_by: 'u1',
  create_by: 'u1',
  create_time: 1,
  update_time: 1,
  ext_data: '{}',
  group_id: project_id,
  group_type: 7,
  resource_id: 'version-1',
  resource_type: 3,
};

const comment: CommentItem = {
  comment_id: 'comment-1',
  type: 1,
  anchor_id: 'anchor-1',
  comment_text: '<p>old</p>',
  at_list: [],
  create_by: 'u1',
  create_time: 1,
  update_time: 1,
  ext_data: '',
};

const commentsEnvelope: EnvelopeOfCommentResourceMulti = {
  code: 0,
  msg: 'success',
  result: { anchors: [anchor], comments: [comment], count: 1 },
};

const updatedEnvelope: EnvelopeOfCommentUpdated = {
  code: 0,
  msg: '成功',
  result: { comment_id: 'comment-1', update_time: 123 },
};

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
  mockedApi.listCommentsByResources.mockResolvedValue({ data: commentsEnvelope } as never);
  mockedApi.getUserDetail.mockResolvedValue({
    data: { code: '00000', msg: 'success', result: { id: 'u1', name: '张三', nickname: '张三' } },
  } as never);
  mockedApi.updateComment.mockResolvedValue({ data: updatedEnvelope } as never);
  client = await connectClient();
});

function callTool(args: Record<string, unknown>): Promise<any> {
  return client.callTool({ name: 'updateBoardComment', arguments: args });
}

describe('updateBoardCommentTool', () => {
  it('反查锚点拿到 resource 后更新正文与 at_list', async () => {
    const result = await callTool({
      project_id,
      comment_id: 'comment-1',
      content: '请 @[Flycran](3f2504e0-4f89-41d3-9a0c-0305e82c3301) 确认',
    });

    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toEqual({
      comment_id: 'comment-1',
      update_time: 123,
    });
    expect(mockedApi.updateComment).toHaveBeenCalledWith({
      throwOnError: true,
      body: {
        comment_id: 'comment-1',
        comment_text:
          '<p>请 <span data-type="mention" class="lh-comment-mention" data-id="3f2504e0-4f89-41d3-9a0c-0305e82c3301" data-label="Flycran">@Flycran</span> 确认</p>',
        at_list: ['3f2504e0-4f89-41d3-9a0c-0305e82c3301'],
        resource_id: 'version-1',
        resource_type: 3,
      },
    });
  });

  it('评论不存在时报错', async () => {
    const result = await callTool({ project_id, comment_id: 'missing', content: 'x' });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('评论不存在：missing');
    expect(mockedApi.updateComment).not.toHaveBeenCalled();
  });

  it('只能修改自己创建的评论', async () => {
    mockedApi.getUserDetail.mockResolvedValue({
      data: {
        code: '00000',
        msg: 'success',
        result: { id: 'someone-else', name: '李四', nickname: '李四' },
      },
    } as never);

    const result = await callTool({ project_id, comment_id: 'comment-1', content: 'x' });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('只能修改自己创建的评论');
    expect(mockedApi.updateComment).not.toHaveBeenCalled();
  });
});
