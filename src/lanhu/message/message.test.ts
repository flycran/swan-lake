import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getUnreadMessageCount } from '../../api/sdk.gen';
import {
  DEFAULT_POLL_INTERVAL_MS,
  loadUnreadMessageCount,
  parsePollIntervalMs,
  startUnreadMessagePoller,
} from './message';

vi.mock('../../api/sdk.gen', () => ({ getUnreadMessageCount: vi.fn() }));

const mockedApi = vi.mocked({ getUnreadMessageCount });

function mockUnreadCount(result: Record<string, number>): void {
  mockedApi.getUnreadMessageCount.mockResolvedValue({
    data: { code: '00000', msg: 'success', result },
  } as never);
}

describe('parsePollIntervalMs', () => {
  it('不传时取默认 60 秒（60000 毫秒）', () => {
    expect(parsePollIntervalMs(undefined)).toBe(60_000);
    expect(DEFAULT_POLL_INTERVAL_MS).toBe(60_000);
  });

  it('按秒换算为毫秒，0 表示禁用轮询', () => {
    expect(parsePollIntervalMs('30')).toBe(30_000);
    expect(parsePollIntervalMs(30)).toBe(30_000);
    expect(parsePollIntervalMs('0')).toBe(0);
  });

  it('负数或非整数报错', () => {
    for (const raw of ['-1', -1, '1.5', 1.5, 'abc', '', '1e3']) {
      expect(() => parsePollIntervalMs(raw)).toThrow('无效的 --poll-interval');
    }
  });
});

describe('loadUnreadMessageCount', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('不限定模板类别，返回请求的 source_type 对应的未读数', async () => {
    mockUnreadCount({ project: 4 });

    expect(await loadUnreadMessageCount({ source_type: 'project' })).toBe(4);
    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledWith(
      expect.objectContaining({
        query: { source_type: 'project' },
      }),
    );
  });

  it('响应里没有对应 key 时返回 0', async () => {
    mockUnreadCount({});

    expect(await loadUnreadMessageCount()).toBe(0);
  });

  it('传入 team_id / project_id / template_type 时映射为接口参数', async () => {
    mockUnreadCount({ all: 1 });

    await loadUnreadMessageCount({
      team_id: 'team-1',
      project_id: 'project-1',
      template_type: 'comment_image',
    });

    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledWith(
      expect.objectContaining({
        query: {
          source_type: 'all',
          tenant_id: 'team-1',
          project_id: 'project-1',
          template_type: 'comment_image',
        },
      }),
    );
  });
});

describe('startUnreadMessagePoller', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('按间隔轮询未读数，每次轮询都跳过缓存读取', async () => {
    let count = 1;
    mockedApi.getUnreadMessageCount.mockImplementation((async () => ({
      data: { code: '00000', msg: 'success', result: { all: count } },
    })) as never);

    const poller = startUnreadMessagePoller(1000);
    expect(poller.latest()).toBeUndefined();

    await vi.advanceTimersByTimeAsync(1000);
    expect(poller.latest()).toBe(1);
    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledTimes(1);

    count = 5;
    await vi.advanceTimersByTimeAsync(1000);
    expect(poller.latest()).toBe(5);
    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledTimes(2);

    poller.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledTimes(2);
  });

  it('轮询失败保留上一次结果，下一轮继续请求', async () => {
    mockedApi.getUnreadMessageCount.mockResolvedValueOnce({
      data: { code: '00000', msg: 'success', result: { all: 2 } },
    } as never);
    mockedApi.getUnreadMessageCount.mockRejectedValueOnce(new Error('network'));

    const poller = startUnreadMessagePoller(1000);
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(1000);

    expect(poller.latest()).toBe(2);
    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledTimes(2);

    mockedApi.getUnreadMessageCount.mockResolvedValueOnce({
      data: { code: '00000', msg: 'success', result: { all: 6 } },
    } as never);
    await vi.advanceTimersByTimeAsync(1000);
    expect(poller.latest()).toBe(6);
    poller.stop();
  });

  it('refresh 立即请求一次并更新结果', async () => {
    mockUnreadCount({ all: 3 });

    const poller = startUnreadMessagePoller(60_000);
    expect(await poller.refresh()).toBe(3);
    expect(poller.latest()).toBe(3);
    poller.stop();
  });
});

describe('缓存', () => {
  it('相同查询条件命中读缓存，不重复请求', async () => {
    vi.resetAllMocks();
    mockUnreadCount({ all: 7 });

    expect(await loadUnreadMessageCount()).toBe(7);
    expect(await loadUnreadMessageCount()).toBe(7);
    expect(mockedApi.getUnreadMessageCount).toHaveBeenCalledTimes(1);
  });
});
