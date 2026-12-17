import { parseHTML } from 'linkedom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountUpdateStatus } from './update-status';

function makeContainer(): HTMLElement {
  const { document } = parseHTML(
    '<!doctype html><html><body><div id="update-status"></div></body></html>',
  );
  return document.getElementById('update-status') as unknown as HTMLElement;
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('mountUpdateStatus', () => {
  it('请求期间显示 pending，完成后渲染 up-to-date', async () => {
    let resolveFetch!: (response: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      ),
    );
    const container = makeContainer();

    const pending = mountUpdateStatus(container);
    expect(container.dataset.status).toBe('pending');
    expect(container.textContent).toBe('正在检查更新…');

    resolveFetch(jsonResponse({ status: 'up-to-date', currentVersion: '0.7.2' }));
    await pending;
    expect(container.dataset.status).toBe('up-to-date');
    expect(container.textContent).toBe('已是最新版本 v0.7.2');
  });

  it('发现新版本时渲染发布链接', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          status: 'update-available',
          currentVersion: '0.7.2',
          latestVersion: '0.8.0',
          releaseUrl: 'https://example.test/releases/v0.8.0',
        }),
      ),
    );
    const container = makeContainer();

    await mountUpdateStatus(container);
    expect(container.dataset.status).toBe('update-available');
    expect(container.textContent).toBe('发现新版本 v0.8.0（当前 v0.7.2）');
    expect(container.querySelector('a')?.getAttribute('href')).toBe(
      'https://example.test/releases/v0.8.0',
    );
  });

  it('支持 disabled 与后端返回的 backend-error 状态', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ status: 'disabled' }))
        .mockResolvedValueOnce(
          jsonResponse({ status: 'backend-error', message: 'registry unavailable' }),
        ),
    );
    const container = makeContainer();

    await mountUpdateStatus(container);
    expect(container.dataset.status).toBe('disabled');
    expect(container.textContent).toBe('更新检查已关闭');

    await mountUpdateStatus(container);
    expect(container.dataset.status).toBe('backend-error');
    expect(container.textContent).toBe('更新检查暂时不可用');
    expect(container.title).toBe('registry unavailable');
  });

  it('请求失败时转为 backend-error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const container = makeContainer();

    await mountUpdateStatus(container);
    expect(container.dataset.status).toBe('backend-error');
    expect(container.title).toBe('offline');
  });
});
