import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getUnreadMessageCount } from '../api/sdk.gen';
import { createServer } from '../server';
import { UNREAD_MESSAGE_COUNT_URI } from './unreadMessageCount';

vi.mock('../api/sdk.gen', () => ({ getUnreadMessageCount: vi.fn() }));

const mockedApi = vi.mocked({ getUnreadMessageCount });

async function connectClient(options?: { pollIntervalMs?: number }): Promise<{
  client: Client;
  server: ReturnType<typeof createServer>;
}> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer(options);
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, server };
}

function mockCount(count: number): void {
  mockedApi.getUnreadMessageCount.mockResolvedValue({
    data: { code: '00000', msg: 'success', result: { all: count } },
  } as never);
}

function textOf(result: any): { count: number } {
  return JSON.parse(result.contents[0].text);
}

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('消息中心未读通知数量资源', () => {
  it('注册资源并在读取时请求未读数（不限定模板类别）', async () => {
    mockCount(2);
    const { client } = await connectClient();

    const { resources } = await client.listResources();
    expect(resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          uri: UNREAD_MESSAGE_COUNT_URI,
          name: 'unread-message-count',
        }),
      ]),
    );

    const result = await client.readResource({ uri: UNREAD_MESSAGE_COUNT_URI });
    expect(result.contents[0]?.mimeType).toBe('application/json');
    expect(textOf(result)).toEqual({ count: 2 });
    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledWith(
      expect.objectContaining({
        query: { source_type: 'all' },
      }),
    );
  });

  it('未开启轮询时每次读取都即时请求', async () => {
    mockCount(2);
    const { client } = await connectClient();

    await client.readResource({ uri: UNREAD_MESSAGE_COUNT_URI });
    await client.readResource({ uri: UNREAD_MESSAGE_COUNT_URI });

    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledTimes(2);
  });

  it('开启轮询时读取最近一次轮询结果，关闭 server 后停止轮询', async () => {
    vi.useFakeTimers();
    let count = 1;
    mockedApi.getUnreadMessageCount.mockImplementation((async () => ({
      data: { code: '00000', msg: 'success', result: { all: count } },
    })) as never);
    const { client, server } = await connectClient({ pollIntervalMs: 1000 });

    await vi.advanceTimersByTimeAsync(1000);
    count = 4;
    await vi.advanceTimersByTimeAsync(1000);
    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledTimes(2);

    const result = await client.readResource({ uri: UNREAD_MESSAGE_COUNT_URI });
    expect(textOf(result)).toEqual({ count: 4 });
    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledTimes(2);

    await server.close();
    await vi.advanceTimersByTimeAsync(5000);
    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledTimes(2);
  });
});
