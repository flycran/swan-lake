import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import packageJson from '../package.json';

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;

let fetchMock: FetchMock;

function registryResponse(version: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify({ version }), init);
}

async function loadUpdateCheck() {
  vi.resetModules();
  return import('./update-check');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  // vitest.config.ts 默认关掉了版本检测，这里要测真实行为
  vi.stubEnv('SWAN_LAKE_DISABLE_UPDATE_CHECK', '');
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('getUpdateCheckResult', () => {
  it('版本一致时返回 up-to-date，并在冷却期内复用结果', async () => {
    fetchMock.mockImplementation(async () => registryResponse(packageJson.version));
    const { getUpdateCheckResult } = await loadUpdateCheck();

    await expect(getUpdateCheckResult()).resolves.toEqual({
      status: 'up-to-date',
      currentVersion: packageJson.version,
    });
    vi.advanceTimersByTime(60 * 60_000 - 1);
    await expect(getUpdateCheckResult()).resolves.toEqual({
      status: 'up-to-date',
      currentVersion: packageJson.version,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    fetchMock.mockImplementation(async () => registryResponse('9.9.9'));
    await expect(getUpdateCheckResult()).resolves.toMatchObject({
      status: 'update-available',
      latestVersion: '9.9.9',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('发现新版本时返回更新状态与发布页地址', async () => {
    fetchMock.mockImplementation(async () => registryResponse('9.9.9'));
    const { getUpdateCheckResult } = await loadUpdateCheck();

    await expect(getUpdateCheckResult()).resolves.toEqual({
      status: 'update-available',
      currentVersion: packageJson.version,
      latestVersion: '9.9.9',
      releaseUrl: 'https://github.com/flycran/swan-lake/releases/tag/v9.9.9',
    });
  });

  it('并发请求共享同一次查询', async () => {
    let resolveFetch!: (response: Response) => void;
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const { getUpdateCheckResult } = await loadUpdateCheck();

    const first = getUpdateCheckResult();
    const second = getUpdateCheckResult();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch(registryResponse('9.9.9'));
    const expected = {
      status: 'update-available',
      currentVersion: packageJson.version,
      latestVersion: '9.9.9',
      releaseUrl: 'https://github.com/flycran/swan-lake/releases/tag/v9.9.9',
    };
    await expect(Promise.all([first, second])).resolves.toEqual([expected, expected]);
  });

  it('网络异常返回 backend-error，且下次调用会重试', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockRejectedValueOnce(new Error('network down'));
    fetchMock.mockImplementation(async () => registryResponse(packageJson.version));
    const { getUpdateCheckResult } = await loadUpdateCheck();

    await expect(getUpdateCheckResult()).resolves.toEqual({
      status: 'backend-error',
      message: 'network down',
    });
    expect(errorSpy).toHaveBeenCalledTimes(1);

    await expect(getUpdateCheckResult()).resolves.toEqual({
      status: 'up-to-date',
      currentVersion: packageJson.version,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('registry 响应异常时返回 backend-error', async () => {
    fetchMock.mockResolvedValueOnce(new Response('unavailable', { status: 503 }));
    const { getUpdateCheckResult } = await loadUpdateCheck();

    await expect(getUpdateCheckResult()).resolves.toEqual({
      status: 'backend-error',
      message: 'npm registry 返回 HTTP 503',
    });

    fetchMock.mockResolvedValueOnce(registryResponse(undefined));
    await expect(getUpdateCheckResult()).resolves.toEqual({
      status: 'backend-error',
      message: 'npm registry 返回的版本号无效',
    });
  });
});

describe('kickUpdateCheck', () => {
  it('设置 SWAN_LAKE_DISABLE_UPDATE_CHECK 后不发起查询', async () => {
    vi.stubEnv('SWAN_LAKE_DISABLE_UPDATE_CHECK', '1');
    fetchMock.mockImplementation(async () => registryResponse('9.9.9'));
    const { getNewerVersion, kickUpdateCheck } = await loadUpdateCheck();

    kickUpdateCheck();
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(getNewerVersion()).toBeUndefined();
  });

  it('后台查询并保留冷却与新版本快照语义', async () => {
    fetchMock.mockImplementation(async () => registryResponse('9.9.9'));
    const { getNewerVersion, kickUpdateCheck } = await loadUpdateCheck();

    kickUpdateCheck();
    kickUpdateCheck();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getNewerVersion()).toBe('9.9.9');

    kickUpdateCheck();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60 * 60_000);
    kickUpdateCheck();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
