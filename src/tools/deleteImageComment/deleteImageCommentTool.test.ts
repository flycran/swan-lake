import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteImageComment } from '../../api';
import { createServer } from '../../server';

vi.mock('../../api', () => ({ deleteImageComment: vi.fn() }));

const mockedApi = vi.mocked({ deleteImageComment });

const project_id = '11111111-1111-4111-8111-111111111111';
const image_id = '22222222-2222-4222-8222-222222222222';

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
      query: { comment_id: 'comment-1', image_id, project_id, update_time: 1 },
    });
  });

  it('接口返回 10012 时透出错误', async () => {
    mockedApi.deleteImageComment.mockResolvedValue({
      data: { code: '10012', msg: 'Comment is empty or not allowed' },
    } as never);

    const result = await callTool({ project_id, image_id, comment_id: 'missing' });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Comment is empty or not allowed');
  });
});
