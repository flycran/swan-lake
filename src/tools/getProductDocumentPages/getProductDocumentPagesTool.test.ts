import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAxurePage, loadAxureProject } from '../../lanhu/document/axure/load';
import { renderDocumentPages } from '../../lanhu/document/browser/render';
import { documentStoreDir } from '../../lanhu/document/store';
import { createServer } from '../../server';

vi.mock('../../lanhu/document/axure/load', () => ({
  loadAxureProject: vi.fn(),
  loadAxurePage: vi.fn(),
}));
vi.mock('../../lanhu/document/browser/render', () => ({ renderDocumentPages: vi.fn() }));
vi.mock('../../lanhu/document/store', () => ({ documentStoreDir: vi.fn() }));

const mockedProject = vi.mocked(loadAxureProject);
const mockedPage = vi.mocked(loadAxurePage);
const mockedRender = vi.mocked(renderDocumentPages);
const mockedStoreDir = vi.mocked(documentStoreDir);

const projectId = '00000000-0000-4000-8000-000000000001';
const docId = '00000000-0000-4000-8000-000000000002';
const storeDir = '/tmp/swan-lake-test-store';

function pageRef(index: number) {
  return { file: `page-${index}.html`, name: `页面 ${index}`, path: [], depth: 0 };
}

function project(count: number) {
  return {
    meta: { name: 'Axure 文档', type: 'axure', version: '1' },
    mapping: { pages: {}, sitemap: { rootNodes: [] } },
    pages: Array.from({ length: count }, (_, index) => pageRef(index + 1)),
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
    name: 'getProductDocumentPages',
    arguments: { project_id: projectId, doc_id: docId, ...args },
  });
}

function textOf(result: any): string {
  return result.content
    .filter((item: any) => item.type === 'text')
    .map((item: any) => item.text)
    .join('\n');
}

function payloadOf(result: any): any {
  return JSON.parse(result.content[0].text);
}

let client: Client;

beforeEach(async () => {
  vi.clearAllMocks();
  mockedStoreDir.mockReturnValue(storeDir);
  mockedProject.mockResolvedValue(project(2) as never);
  mockedPage.mockResolvedValue({
    page: {},
    index: new Map(),
    resourceIssues: [],
    mappingPath: '/tmp/mapping.json',
  } as never);
  mockedRender.mockResolvedValue([
    {
      entry: 'page-1.html',
      title: '页面 1',
      screenshots: [Buffer.from([1])],
      diagnostics: [],
    },
    { entry: 'page-2.html', title: '页面 2', screenshots: [], diagnostics: ['pageerror: boom'] },
  ] as never);
  client = await connectClient();
});

describe('getProductDocumentPagesTool', () => {
  it('不截图时返回文档信息和完整页面目录', async () => {
    const result = await callTool();

    expect(payloadOf(result)).toEqual({
      document: { doc_id: docId, name: 'Axure 文档', version: '1' },
      total: 2,
      pages: [pageRef(1), pageRef(2)],
    });
    expect(mockedPage).not.toHaveBeenCalled();
    expect(mockedRender).not.toHaveBeenCalled();
  });

  it('截图时返回成功页面的文件路径，并提示资源与截图失败', async () => {
    mockedProject.mockResolvedValue(project(3) as never);
    mockedPage.mockImplementation(
      async (_project, file) =>
        ({
          page: {},
          index: new Map(),
          resourceIssues: file === 'page-1.html' ? ['bad.png：下载失败'] : [],
          mappingPath: '/tmp/mapping.json',
        }) as never,
    );
    mockedRender.mockResolvedValue([
      {
        entry: 'page-1.html',
        title: '页面 1',
        screenshots: [Buffer.from([1])],
        diagnostics: [],
      },
      { entry: 'page-2.html', title: '页面 2', screenshots: [], diagnostics: ['pageerror: boom'] },
      { entry: 'page-3.html', title: '页面 3', screenshots: [], diagnostics: [] },
    ] as never);

    const result = await callTool({ screenshots: true });
    const payload = payloadOf(result);

    expect(payload.pages[0].screenshot).toMatch(/[/\\]swan-lake[/\\]file[/\\][0-9a-f-]+\.png$/);
    expect(payload.pages[1].screenshot).toBeUndefined();
    expect(payload.pages[2].screenshot).toBeUndefined();
    expect(textOf(result)).toContain('page-1.html：bad.png：下载失败');
    expect(textOf(result)).toContain('页面 page-2.html 截图失败：pageerror: boom');
    expect(textOf(result)).toContain('页面 page-3.html 截图失败');
  });

  it('超过 20 页时只处理前 20 页并提示截断', async () => {
    mockedProject.mockResolvedValue(project(21) as never);
    mockedPage.mockResolvedValue({
      page: {},
      index: new Map(),
      resourceIssues: [],
      mappingPath: '/tmp/mapping.json',
    } as never);
    mockedRender.mockResolvedValue(
      Array.from({ length: 20 }, (_, index) => ({
        entry: pageRef(index + 1).file,
        title: `页面 ${index + 1}`,
        screenshots: [Buffer.from([index])],
        diagnostics: [],
      })) as never,
    );

    const result = await callTool({ screenshots: true });
    const payload = payloadOf(result);

    expect(mockedPage).toHaveBeenCalledTimes(20);
    expect(mockedRender).toHaveBeenCalledWith(
      expect.objectContaining({
        pages: Array.from({ length: 20 }, (_, index) => ({
          entry: pageRef(index + 1).file,
          index: new Map(),
        })),
      }),
    );
    expect(payload.pages).toHaveLength(21);
    expect(payload.pages[20].screenshot).toBeUndefined();
    expect(textOf(result)).toContain('超过 20 页上限');
  });

  it('读取工程失败时返回工具错误', async () => {
    mockedProject.mockRejectedValue(new Error('mapping 拉取失败'));

    const result = await callTool();

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('mapping 拉取失败');
    expect(mockedPage).not.toHaveBeenCalled();
  });
});
