import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
    const preview = await startAxurePreviewServer({ mappingPath });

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

  it('非法 sign_md5 返回 404 和错误信息', async () => {
    const mappingPath = path.join(cacheDir, 'invalid.mapping.json');
    await writeFile(
      mappingPath,
      JSON.stringify({ url: 'bad.html', html: { src: 'bad.html', sign_md5: '../evil' } }),
    );
    const preview = await startAxurePreviewServer({ mappingPath, host: '127.0.0.1' });

    try {
      const response = await fetch(new URL('bad.html', preview.url));
      expect(response.status).toBe(404);
      expect(await response.text()).toContain('非法 sign_md5');
    } finally {
      preview.server.close();
    }
  });

  it('动态 prepare HTML 并按原始路径返回 md5 资源', async () => {
    const mappingPath = path.join(cacheDir, 'page.mapping.json');
    await writeFile(mappingPath, JSON.stringify(mapping));
    const preview = await startAxurePreviewServer({ mappingPath, host: '127.0.0.1' });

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
