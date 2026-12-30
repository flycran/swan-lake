import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { updateImageComment } from '../../api/sdk.gen';
import { ApiBusinessError } from '../../lanhu/api/client-config';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({ updateImageComment: vi.fn() }));

const mockedApi = vi.mocked({ updateImageComment });

const project_id = '11111111-1111-4111-8111-111111111111';
const team_id = '22222222-2222-4222-8222-222222222222';
const comment_id = 'comment-1';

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
  mockedApi.updateImageComment.mockResolvedValue({
    data: { code: '00000', msg: 'success' },
  } as never);
  client = await connectClient();
});

function callTool(args: Record<string, unknown>): Promise<any> {
  return client.callTool({ name: 'markCommentRead', arguments: args });
}

describe('markCommentReadTool', () => {
  it('用评论 PUT 接口把评论标记已读（read=true）', async () => {
    const result = await callTool({ project_id, comment_id, team_id });

    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toEqual({ comment_id });
    expect(mockedApi.updateImageComment).toHaveBeenCalledWith({
      throwOnError: true,
      body: {
        project_id,
        comment_id,
        read: true,
        update_time: 1,
        team_id,
      },
    });
  });

  it('不传 team_id 时不带该字段', async () => {
    await callTool({ project_id, comment_id });

    expect(mockedApi.updateImageComment).toHaveBeenCalledWith({
      throwOnError: true,
      body: { project_id, comment_id, read: true, update_time: 1 },
    });
  });

  it('接口失败时返回错误信息', async () => {
    mockedApi.updateImageComment.mockRejectedValue(
      new ApiBusinessError('10012', 'Comment is empty or not allowed'),
    );

    const result = await callTool({ project_id, comment_id });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Comment is empty or not allowed');
  });
});
