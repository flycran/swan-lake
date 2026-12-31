import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAxurePreviewRoutes, startAxurePreviewServer } from './preview-server';

const mapping = {
  url: '首页.html',
  styles: { 'data/styles.css': { sign_md5: 'cached.css' } },
  scripts: {
    'data/document.js': { sign_md5: 'document.js' },
    'files/首页/data.js': { sign_md5: 'page-data.js' },
  },
  images: { 'images/首页/u4.png': { sign_md5: 'u4.png' } },
  html: { src: '首页.html', sign_md5: 'page.html' },
  dataJs: { src: 'files/首页/data.js', sign_md5: 'page-data.js' },
};

let cacheDir: string;

beforeEach(async () => {
  cacheDir = await mkdtemp(path.join(tmpdir(), 'axure-preview-'));
  await writeFile(path.join(cacheDir, 'page.html'), '<body data-src="x"></body>');
  await writeFile(path.join(cacheDir, 'cached.css'), 'body{}');
  await writeFile(path.join(cacheDir, 'document.js'), 'window.documentJs=true;');
  await writeFile(path.join(cacheDir, 'page-data.js'), 'window.pageData=true;');
  await writeFile(path.join(cacheDir, 'u4.png'), 'png');
});

afterEach(async () => {
  await rm(cacheDir, { recursive: true, force: true });
});

describe('buildAxurePreviewRoutes', () => {
  it('空 mapping 不产生路由', () => {
    expect(buildAxurePreviewRoutes({ url: '' })).toEqual({
      routes: new Map(),
      htmlSources: new Set(),
    });
  });

  it('从单页 mapping 构建原始路径到 md5 文件的路由', () => {
    const { routes, htmlSources } = buildAxurePreviewRoutes(mapping);
    expect(routes.get('首页.html')).toBe('page.html');
    expect(routes.get('data/styles.css')).toBe('cached.css');
    expect(routes.get('data/document.js')).toBe('document.js');
    expect(routes.get('files/首页/data.js')).toBe('page-data.js');
    expect(routes.get('images/首页/u4.png')).toBe('u4.png');
    expect(htmlSources.has('首页.html')).toBe(true);
  });
});

describe('startAxurePreviewServer', () => {
  it('没有 host/port 时使用默认值，并用 html.src 作为入口', async () => {
    const mappingPath = path.join(cacheDir, 'fallback.mapping.json');
    await writeFile(
      mappingPath,
      JSON.stringify({ html: { src: '首页.html', sign_md5: 'page.html' } }),
    );
    const preview = await startAxurePreviewServer({ mapping: mappingPath });

    try {
      const html = await fetch(preview.url);
      expect(html.status).toBe(200);
      expect(preview.host).toBe('127.0.0.1');
      expect(preview.port).toBeGreaterThan(0);
      expect(await html.text()).toContain('src="x"');
    } finally {
      preview.server.close();
    }
  });

  it('非法 sign_md5 返回 404', async () => {
    const mappingPath = path.join(cacheDir, 'invalid.mapping.json');
    await writeFile(
      mappingPath,
      JSON.stringify({ url: 'bad.html', html: { src: 'bad.html', sign_md5: '../evil' } }),
    );
    const preview = await startAxurePreviewServer({ mapping: mappingPath, host: '127.0.0.1' });

    try {
      const response = await fetch(new URL('bad.html', preview.url));
      expect(response.status).toBe(404);
    } finally {
      preview.server.close();
    }
  });

  it('动态 prepare HTML 并按原始路径返回 md5 资源', async () => {
    const mappingPath = path.join(cacheDir, 'page.mapping.json');
    await writeFile(mappingPath, JSON.stringify(mapping));
    const preview = await startAxurePreviewServer({ mapping: mappingPath, host: '127.0.0.1' });

    try {
      const html = await fetch(preview.url);
      expect(html.status).toBe(200);
      expect(html.headers.get('content-type')).toContain('text/html');
      expect(await html.text()).toContain('src="x"');

      const css = await fetch(new URL('data/styles.css', preview.url));
      expect(css.status).toBe(200);
      expect(await css.text()).toBe('body{}');

      const pageData = await fetch(new URL('files/%E9%A6%96%E9%A1%B5/data.js', preview.url));
      expect(pageData.status).toBe(200);
      expect(await pageData.text()).toBe('window.pageData=true;');

      const missing = await fetch(new URL('images/missing.png', preview.url));
      expect(missing.status).toBe(404);
    } finally {
      preview.server.close();
    }
  });
});

describe('startAxurePreviewServer 远程 mapping', () => {
  const remoteFiles: Record<string, string> = {
    '/axure/mapping.json': JSON.stringify(mapping),
    '/axure/page.html': '<body data-src="x"></body>',
    '/axure/cached.css': 'body{}',
  };

  async function startRemote(token?: string) {
    const server = createServer((request, response) => {
      if (token && request.headers.authorization !== `Bearer ${token}`) {
        response.statusCode = 401;
        response.end('Unauthorized');
        return;
      }
      const body = remoteFiles[request.url ?? ''];
      if (!body) {
        response.statusCode = 404;
        response.end('Not Found');
        return;
      }
      response.end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    return { server, base: `http://127.0.0.1:${address.port}/axure/` };
  }

  it('从远程 mapping URL 读取页面并代理同目录资源', async () => {
    const remote = await startRemote();
    const preview = await startAxurePreviewServer({ mapping: `${remote.base}mapping.json` });

    try {
      const html = await fetch(preview.url);
      expect(html.status).toBe(200);
      expect(await html.text()).toContain('src="x"');

      const css = await fetch(new URL('data/styles.css', preview.url));
      expect(css.status).toBe(200);
      expect(await css.text()).toBe('body{}');

      const missing = await fetch(new URL('images/missing.png', preview.url));
      expect(missing.status).toBe(404);
    } finally {
      preview.server.close();
      remote.server.close();
    }
  });

  it('远程响应体读取超时，超时覆盖到响应体读完', async () => {
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
    let requestArrived!: () => void;
    const arrived = new Promise<void>((resolve) => {
      requestArrived = resolve;
    });
    const remote = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      // 只写一半响应体就停住，模拟对端回包后卡住
      response.write('{');
      requestArrived();
    });
    await new Promise<void>((resolve) => remote.listen(0, '127.0.0.1', resolve));
    const address = remote.address() as AddressInfo;

    try {
      const starting = startAxurePreviewServer({
        mapping: `http://127.0.0.1:${address.port}/axure/mapping.json`,
      });
      const rejection = expect(starting).rejects.toThrow('请求超时');
      await arrived;
      controller.abort(
        new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
      );
      await rejection;
      expect(timeout).toHaveBeenCalledWith(30_000);
    } finally {
      timeout.mockRestore();
      remote.closeAllConnections();
      remote.close();
    }
  });

  it('远程服务要求 token 时通过 token 访问，缺失时提示 SWAN_LAKE_TOKEN', async () => {
    const remote = await startRemote('secret');

    try {
      await expect(
        startAxurePreviewServer({ mapping: `${remote.base}mapping.json` }),
      ).rejects.toThrow('SWAN_LAKE_TOKEN');

      const preview = await startAxurePreviewServer({
        mapping: `${remote.base}mapping.json`,
        token: 'secret',
      });
      try {
        const html = await fetch(preview.url);
        expect(html.status).toBe(200);
      } finally {
        preview.server.close();
      }
    } finally {
      remote.server.close();
    }
  });
});
