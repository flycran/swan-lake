import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDocRouteHandler, docHost, docUrl, resolveRequestPath } from './route';

const STORE = path.join('.cache', 'axure-test', 'route-test');

interface FakeRoute {
  url: string;
  aborted: boolean;
  fulfilled: { status?: number; body?: unknown; path?: string } | null;
}

function fakeRoute(url: string): { route: any; state: FakeRoute } {
  const state: FakeRoute = { url, aborted: false, fulfilled: null };
  const route = {
    request: () => ({ url: () => state.url }),
    abort: async () => {
      state.aborted = true;
    },
    fulfill: async (options: { status?: number; body?: unknown; path?: string }) => {
      state.fulfilled = options;
    },
  };
  return { route, state };
}

beforeEach(async () => {
  await mkdir(STORE, { recursive: true });
  await writeFile(
    path.join(STORE, 'aaa.html'),
    '<html><body style="display: none;">hi</body></html>',
  );
  await writeFile(path.join(STORE, 'bbb.css'), 'body{margin:0}');
});

describe('docHost / docUrl', () => {
  it('按 docId 生成子域，中文路径逐段编码', () => {
    expect(docHost('2ee2f726')).toBe('d-2ee2f726.axure.local');
    expect(docUrl('abc', 'files/发现-推荐/data.js')).toBe(
      'http://d-abc.axure.local/files/%E5%8F%91%E7%8E%B0-%E6%8E%A8%E8%8D%90/data.js',
    );
  });
});

describe('resolveRequestPath', () => {
  it('解码并去掉前导斜杠', () => {
    expect(resolveRequestPath('/files/%E5%8F%91%E7%8E%B0/data.js')).toBe('files/发现/data.js');
  });
});

describe('createDocRouteHandler', () => {
  const index = new Map([
    ['page.html', 'aaa.html'],
    ['data/styles.css', 'bbb.css'],
  ]);

  it('命中普通资源时按 md5 文件返回', async () => {
    const { route, state } = fakeRoute('http://d-abc.axure.local/data/styles.css');
    await createDocRouteHandler({ docId: 'abc', index, storeDir: STORE })(route);
    expect(state.aborted).toBe(false);
    expect(state.fulfilled?.path).toBe(path.join(STORE, 'bbb.css'));
  });

  it('HTML 走渲染改写后再返回', async () => {
    const { route, state } = fakeRoute('http://d-abc.axure.local/page.html');
    await createDocRouteHandler({ docId: 'abc', index, storeDir: STORE })(route);
    const body = String(state.fulfilled?.body);
    expect(body).not.toContain('display: none');
    expect(body).toContain('lanhu_Axure_Mapping_Data');
  });

  it('跨文档域或未收录路径一律 abort', async () => {
    const other = fakeRoute('http://d-other.axure.local/page.html');
    await createDocRouteHandler({ docId: 'abc', index, storeDir: STORE })(other.route);
    expect(other.state.aborted).toBe(true);

    const missing = fakeRoute('http://d-abc.axure.local/nope.js');
    await createDocRouteHandler({ docId: 'abc', index, storeDir: STORE })(missing.route);
    expect(missing.state.aborted).toBe(true);
  });
});
