import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CommentAnchor,
  CommentItem,
  EnvelopeOfCommentAnchorUpdated,
  EnvelopeOfCommentCreated,
  EnvelopeOfCommentResourceMulti,
  EnvelopeOfProjectImages,
  EnvelopeOfUserDetail,
} from '../../api';
import {
  createComment,
  getUserDetail,
  listCommentsByResources,
  listProjectImages,
  listProjectUsernames,
  updateCommentAnchor,
} from '../../api/sdk.gen';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({
  createComment: vi.fn(),
  getUserDetail: vi.fn(),
  listCommentsByResources: vi.fn(),
  listProjectImages: vi.fn(),
  listProjectUsernames: vi.fn(),
  updateCommentAnchor: vi.fn(),
}));

const mockedApi = vi.mocked({
  createComment,
  getUserDetail,
  listCommentsByResources,
  listProjectImages,
  listProjectUsernames,
  updateCommentAnchor,
});

const project_id = '11111111-1111-4111-8111-111111111111';
const image_id = '22222222-2222-4222-8222-222222222222';

const anchor: CommentAnchor = {
  anchor_id: 'anchor-1',
  anchor_uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  op_status: 1,
  op_time: 1,
  op_by: 'u1',
  create_by: 'u1',
  create_time: 1,
  update_time: 1,
  ext_data: JSON.stringify({ position_x: 0.5, position_y: 0.5, position: { x: 60, y: 45 } }),
  group_id: project_id,
  group_type: 7,
  resource_id: 'version-1',
  resource_type: 3,
};

const rootComment: CommentItem = {
  comment_id: 'comment-root',
  type: 1,
  anchor_id: 'anchor-1',
  comment_text: '<p>root</p>',
  at_list: [],
  create_by: 'u1',
  create_time: 1,
  update_time: 1,
  ext_data: '',
};

const replyComment: CommentItem = {
  ...rootComment,
  comment_id: 'comment-reply',
  type: 2,
  parent_id: 'comment-root',
};

const commentsEnvelope: EnvelopeOfCommentResourceMulti = {
  code: 0,
  msg: 'success',
  result: { anchors: [anchor], comments: [rootComment, replyComment], count: 1 },
};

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
        position_x: 10,
        position_y: 20,
        width: 100,
        height: 50,
      },
    ],
  },
};

const userEnvelope: EnvelopeOfUserDetail = {
  code: '00000',
  msg: 'success',
  result: { id: 'u1', name: '张三.星宿', nickname: '张三.星宿', avatar: '', color: '' },
};

const createdEnvelope: EnvelopeOfCommentCreated = {
  code: 0,
  msg: '成功',
  result: {
    comment_id: 'comment-new',
    create_by: 'u1',
    create_time: 1,
    anchor_id: 'anchor-new',
    anchor_uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    op_status: 1,
  },
};

const projectUsersEnvelope = {
  result: [{ id: 'u1', username: '张三.星宿', nickname: '张三' }],
};

const anchorUpdatedEnvelope: EnvelopeOfCommentAnchorUpdated = {
  code: 0,
  msg: '成功',
  result: {
    anchor_id: 'anchor-new',
    op_status: 1,
    op_time: 1,
    op_by: 'u1',
    ext_data: '{}',
    update_time: 1,
    update_by: 'u1',
  },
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
  mockedApi.listProjectImages.mockResolvedValue({ data: imagesEnvelope } as never);
  mockedApi.getUserDetail.mockResolvedValue({ data: userEnvelope } as never);
  mockedApi.listCommentsByResources.mockResolvedValue({ data: commentsEnvelope } as never);
  mockedApi.listProjectUsernames.mockResolvedValue({ data: projectUsersEnvelope } as never);
  mockedApi.createComment.mockResolvedValue({ data: createdEnvelope } as never);
  mockedApi.updateCommentAnchor.mockResolvedValue({ data: anchorUpdatedEnvelope } as never);
  client = await connectClient();
});

function callTool(args: Record<string, unknown>): Promise<any> {
  return client.callTool({ name: 'createBoardComment', arguments: args });
}

function payloadOf(result: any): any {
  expect(result.isError).toBeUndefined();
  return JSON.parse(result.content[0].text);
}

describe('createBoardCommentTool', () => {
  it('在画板上新建评论：生成 ext_data、提及 span，并回写 comment_id', async () => {
    const payload = payloadOf(
      await callTool({
        project_id,
        image_id,
        x: 60,
        y: 45,
        content: '请 @[Flycran](3f2504e0-4f89-41d3-9a0c-0305e82c3301) 看下',
      }),
    );

    expect(payload).toEqual({ comment_id: 'comment-new' });

    const body = mockedApi.createComment.mock.calls[0]?.[0]?.body as any;
    expect(body).toMatchObject({
      resource_id: 'version-1',
      resource_type: 3,
      group_id: project_id,
      group_type: 7,
      type: 1,
      at_list: ['3f2504e0-4f89-41d3-9a0c-0305e82c3301'],
      comment_text:
        '<p>请 <span data-type="mention" class="lh-comment-mention" data-id="3f2504e0-4f89-41d3-9a0c-0305e82c3301" data-label="Flycran">@Flycran</span> 看下</p>',
    });
    expect(body.anchor_uuid).toMatch(/^[0-9a-f-]{36}$/);

    const ext = JSON.parse(body.ext_data);
    expect(ext).toEqual({
      position_x: 0.5,
      position_y: 0.5,
      position: { x: 60, y: 45 },
      image_id,
      version_id: 'version-1',
      user: { id: 'u1', name: '张三.星宿', nickname: '张三', avatar: '', color: '' },
      content_text: '请 @Flycran 看下',
    });

    const anchorBody = mockedApi.updateCommentAnchor.mock.calls[0]?.[0]?.body as any;
    expect(anchorBody).toMatchObject({
      anchor_id: 'anchor-new',
      resource_id: 'version-1',
      resource_type: 3,
      op_status: 1,
    });
    expect(JSON.parse(anchorBody.ext_data)).toMatchObject({ comment_id: 'comment-new' });
  });

  it('锚点回写失败时仍返回已创建的评论并给出提示', async () => {
    mockedApi.updateCommentAnchor.mockRejectedValue(new Error('anchor update failed'));

    const result = await callTool({
      project_id,
      image_id,
      x: 60,
      y: 45,
      content: '请 @[Flycran](3f2504e0-4f89-41d3-9a0c-0305e82c3301) 看下',
    });

    expect(result.isError).toBeUndefined();
    expect(payloadOf(result)).toEqual({ comment_id: 'comment-new' });
    const text = result.content.map((block: { text?: string }) => block.text ?? '').join('\n');
    expect(text).toContain('评论已创建');
    expect(text).toContain('anchor update failed');
  });

  it('回复根评论：复用该评论的锚点，type=2 且带 parent_id', async () => {
    const payload = payloadOf(
      await callTool({ project_id, reply_to: 'comment-root', content: '回复一下' }),
    );

    expect(payload).toEqual({ comment_id: 'comment-new' });
    expect(mockedApi.createComment).toHaveBeenCalledWith({
      throwOnError: true,
      body: {
        anchor_id: 'anchor-1',
        anchor_uuid: anchor.anchor_uuid,
        resource_id: 'version-1',
        resource_type: 3,
        ext_data: anchor.ext_data,
        comment_text: '<p>回复一下</p>',
        at_list: [],
        type: 2,
        parent_id: 'comment-root',
      },
    });
    expect(mockedApi.updateCommentAnchor).not.toHaveBeenCalled();
  });

  it('不支持回复的回复、reply_to 与坐标不能混用、缺少坐标时报错', async () => {
    const toReply = await callTool({ project_id, reply_to: 'comment-reply', content: 'x' });
    expect(toReply.isError).toBe(true);
    expect(toReply.content[0].text).toContain('不支持回复的回复');

    const mixed = await callTool({ project_id, reply_to: 'comment-root', image_id, content: 'x' });
    expect(mixed.isError).toBe(true);
    expect(mixed.content[0].text).toContain('不能和 image_id');

    const missing = await callTool({ project_id, image_id, content: 'x' });
    expect(missing.isError).toBe(true);
    expect(missing.content[0].text).toContain('新建评论需要 image_id、x、y');

    const unknown = await callTool({ project_id, reply_to: 'missing', content: 'x' });
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0].text).toContain('评论不存在：missing');
  });

  it('坐标不在画板范围内或画板不存在时报错', async () => {
    const outOfRange = await callTool({ project_id, image_id, x: 500, y: 45, content: 'x' });
    expect(outOfRange.isError).toBe(true);
    expect(outOfRange.content[0].text).toContain('不在画板');

    const missingImage = await callTool({
      project_id,
      image_id: '33333333-3333-4333-8333-333333333333',
      x: 20,
      y: 20,
      content: 'x',
    });
    expect(missingImage.isError).toBe(true);
    expect(missingImage.content[0].text).toContain('画板不存在');
  });
});
