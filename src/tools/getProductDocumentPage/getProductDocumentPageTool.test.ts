import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAxurePage, loadAxureProject } from '../../lanhu/document/axure/load';
import { renderDocumentPage } from '../../lanhu/document/browser/render';
import { documentFileLocation, documentStoreDir } from '../../lanhu/document/store';
import { createServer } from '../../server';
import { BrowserMissingError } from '../../utils/browser';

vi.mock('../../lanhu/document/axure/load', () => ({
  loadAxureProject: vi.fn(),
  loadAxurePage: vi.fn(),
}));
vi.mock('../../lanhu/document/browser/render', () => ({ renderDocumentPage: vi.fn() }));
vi.mock('../../lanhu/document/store', () => ({
  documentStoreDir: vi.fn(),
  documentFileLocation: vi.fn(),
}));

const mockedProject = vi.mocked(loadAxureProject);
const mockedPage = vi.mocked(loadAxurePage);
const mockedRender = vi.mocked(renderDocumentPage);
const mockedStoreDir = vi.mocked(documentStoreDir);
const mockedFileLocation = vi.mocked(documentFileLocation);

const projectId = '00000000-0000-4000-8000-000000000001';
const docId = '00000000-0000-4000-8000-000000000002';
const pageFile = 'home.html';

let storeDir: string;
let client: Client;

function project(pages = [{ file: pageFile, name: '首页', path: [], depth: 0 }]) {
  return {
    meta: { type: 'axure', version: '1' },
    mapping: { pages: {}, sitemap: { rootNodes: [] } },
    pages,
  };
}

function loadedPage(overrides: Record<string, unknown> = {}) {
  return {
    page: {
      url: pageFile,
      html: { src: 'index.html', sign_md5: 'html-md5' },
      styles: {},
    },
    index: new Map([['index.html', 'html-md5']]),
    resourceIssues: [],
    mappingPath: path.join(storeDir, 'mapping.json'),
    ...overrides,
  };
}

async function connectClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function callTool(args: Record<string, unknown> = {}): Promise<any> {
  return client.callTool({
    name: 'getProductDocumentPage',
    arguments: { project_id: projectId, doc_id: docId, page: pageFile, ...args },
  });
}

function textOf(result: any): string {
  return result.content
    .filter((item: any) => item.type === 'text')
    .map((item: any) => item.text)
    .join('\n');
}

beforeEach(async () => {
  vi.clearAllMocks();
  storeDir = await mkdtemp(path.join(tmpdir(), 'swan-lake-page-'));
  mockedStoreDir.mockReturnValue(storeDir);
  mockedFileLocation.mockImplementation((filePath) => filePath);
  mockedProject.mockResolvedValue(project() as never);
  mockedPage.mockResolvedValue(loadedPage() as never);
  mockedRender.mockResolvedValue({
    url: 'https://example.test/home.html',
    title: '首页',
    diagnostics: [],
    screenshot: Buffer.from([1, 2, 3]),
  } as never);
  client = await connectClient();
});

afterEach(async () => {
  await rm(storeDir, { recursive: true, force: true });
});

describe('getProductDocumentPageTool', () => {
  it('preview 返回页面 mapping 地址，并透传资源问题', async () => {
    mockedPage.mockResolvedValue(loadedPage({ resourceIssues: ['bad.png：下载失败'] }) as never);

    const result = await callTool({ format: 'preview' });

    expect(mockedFileLocation).toHaveBeenCalledWith(path.join(storeDir, 'mapping.json'));
    expect(result.content[0]).toEqual({
      type: 'text',
      text: path.join(storeDir, 'mapping.json'),
    });
    expect(textOf(result)).toContain('bad.png：下载失败');
  });

  it('preview 在 HTTP 模式下返回 mapping 的下载 URL', async () => {
    mockedFileLocation.mockReturnValue('http://127.0.0.1:3000/axure/mapping.json');

    const result = await callTool({ format: 'preview' });

    expect(textOf(result)).toContain('http://127.0.0.1:3000/axure/mapping.json');
  });

  it('html 读取本地入口和样式并返回内联 HTML', async () => {
    await writeFile(path.join(storeDir, 'html-md5'), '<html><body><h1>Hello</h1></body></html>');
    await writeFile(path.join(storeDir, 'css-md5'), 'h1 { color: red; }');
    mockedPage.mockResolvedValue(
      loadedPage({
        page: {
          url: pageFile,
          html: { src: 'index.html', sign_md5: 'html-md5' },
          styles: { 'style.css': { sign_md5: 'css-md5' }, 'missing.css': { sign_md5: 'x' } },
        },
        index: new Map([
          ['index.html', 'html-md5'],
          ['style.css', 'css-md5'],
        ]),
      }) as never,
    );

    const result = await callTool({ format: 'html' });

    expect(textOf(result)).toContain('```html');
    expect(textOf(result)).toContain('<h1>Hello</h1>');
    expect(textOf(result)).toContain('h1 { color: red; }');
    expect(mockedRender).not.toHaveBeenCalled();
  });

  it('html 配合 textOutput=file 写入临时文件', async () => {
    await writeFile(path.join(storeDir, 'html-md5'), '<html><body><p>保存</p></body></html>');

    const result = await callTool({ format: 'html', textOutput: 'file' });
    const filePath = textOf(result);

    expect(filePath).toMatch(/[/\\]swan-lake[/\\]file[/\\][0-9a-f-]+\.html$/);
    expect(await readFile(filePath, 'utf8')).toContain('<p>保存</p>');
  });

  it('html 配合 textOutput=resource 返回资源内容块', async () => {
    await writeFile(path.join(storeDir, 'html-md5'), '<html><body><p>资源</p></body></html>');

    const result = await callTool({ format: 'html', textOutput: 'resource' });
    const resource = result.content.find((block: { type: string }) => block.type === 'resource');

    expect(resource.resource.mimeType).toBe('text/html');
    expect(Buffer.from(resource.resource.blob, 'base64').toString('utf8')).toContain('<p>资源</p>');
  });

  it('screenshot 默认返回图片', async () => {
    const result = await callTool({ format: 'screenshot' });

    expect(result.content).toEqual([
      {
        type: 'image',
        data: Buffer.from([1, 2, 3]).toString('base64'),
        mimeType: 'image/png',
      },
    ]);
    expect(mockedRender).toHaveBeenCalledWith({
      docId,
      index: new Map([['index.html', 'html-md5']]),
      storeDir,
      entry: pageFile,
      headless: true,
      screenshot: true,
    });
  });

  it('screenshot 配合 output=path 返回本地文件', async () => {
    const result = await callTool({ format: 'screenshot', output: 'path' });

    expect(textOf(result)).toMatch(/^已生成文件: .+[/\\]swan-lake[/\\]file[/\\][0-9a-f-]+\.png$/);
  });

  it('screenshot 配合 output=resource 返回资源内容块', async () => {
    const result = await callTool({ format: 'screenshot', output: 'resource' });

    expect(result.content).toEqual([
      {
        type: 'resource',
        resource: {
          uri: expect.stringMatching(/^swan-lake:\/\/resource\//),
          mimeType: 'image/png',
          blob: Buffer.from([1, 2, 3]).toString('base64'),
        },
      },
    ]);
  });

  it('页面不存在时直接报错', async () => {
    mockedProject.mockResolvedValue(
      project([{ file: 'other.html', name: '其他', path: [], depth: 0 }]) as never,
    );

    const result = await callTool();

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('页面不存在：home.html');
    expect(mockedPage).not.toHaveBeenCalled();
  });

  it('页面没有 HTML 入口时 html 模式报错', async () => {
    mockedPage.mockResolvedValue(
      loadedPage({
        page: { url: pageFile },
      }) as never,
    );

    const result = await callTool({ format: 'html' });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('找不到html入口');
  });

  it('页面 HTML 缺少 mapping 地址时 html 模式报错', async () => {
    mockedPage.mockResolvedValue(
      loadedPage({
        page: { url: pageFile, html: { src: 'missing.html', sign_md5: 'x' } },
      }) as never,
    );

    const result = await callTool({ format: 'html' });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('页面缺少 HTML 地址');
  });

  it('浏览器缺失时提示改用 html 模式', async () => {
    mockedRender.mockRejectedValue(new BrowserMissingError('/missing/chromium'));

    const result = await callTool({ format: 'screenshot' });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('可以改用 format="html"');
  });

  it('截图结果为空时报错', async () => {
    mockedRender.mockResolvedValue({ screenshot: undefined } as never);

    const result = await callTool({ format: 'screenshot' });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('截图失败');
  });

  it('渲染抛出非浏览器缺失错误时原样透传', async () => {
    mockedRender.mockRejectedValue(new Error('页面崩溃'));

    const result = await callTool({ format: 'screenshot' });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('页面崩溃');
  });
});
