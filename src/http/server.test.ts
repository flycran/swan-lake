import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configureCacheTtl,
  configureHeaderCookieMode,
  LANHU_COOKIE_HEADER,
} from '../lanhu/api/client-config';
import { downloadDesignImage } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { documentStoreDir } from '../lanhu/document/store';
import { disableHttpFileOutput, enableHttpFileOutput } from '../tool-result';
import { DEFAULT_CACHE_TTL_MS } from '../utils/cache';
import { type HttpServerHandle, startHttpServer } from './server';

vi.mock('../lanhu/design/load', () => ({ loadDesignTree: vi.fn() }));
vi.mock('../lanhu/asset/download', () => ({ downloadDesignImage: vi.fn() }));

const mockedLoad = vi.mocked(loadDesignTree);
const mockedDownload = vi.mocked(downloadDesignImage);

const projectId = '00000000-0000-4000-8000-000000000001';
const imageId = '00000000-0000-4000-8000-000000000002';
const boardUrl = 'https://example.com/board.png';

const pngAsset = {
  data: new Uint8Array([1, 2, 3]).buffer,
  format: 'png' as const,
  mimeType: 'image/png' as const,
  url: boardUrl,
};

const savedCookie = process.env.LANHU_COOKIE;
let handle: HttpServerHandle | undefined;
let client: Client | undefined;

beforeEach(() => {
  delete process.env.LANHU_COOKIE;
  mockedLoad.mockResolvedValue({
    info: {},
    version: { url: boardUrl },
    tree: { id: 'root', level: 0, width: 10, height: 10, children: [] },
  } as never);
  mockedDownload.mockResolvedValue(pngAsset);
});

afterEach(async () => {
  await client?.close();
  client = undefined;
  await handle?.close();
  handle = undefined;
  disableHttpFileOutput();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  configureCacheTtl(DEFAULT_CACHE_TTL_MS);
  configureHeaderCookieMode(false);
  if (savedCookie === undefined) delete process.env.LANHU_COOKIE;
  else process.env.LANHU_COOKIE = savedCookie;
});

async function connectRaw(url: string, headers?: Record<string, string>): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: headers ? { headers } : undefined,
  });
  const connected = new Client({ name: 'test-client', version: '0.0.0' });
  await connected.connect(transport);
  return connected;
}

async function connect(url: string, headers?: Record<string, string>): Promise<Client> {
  client = await connectRaw(url, headers);
  return client;
}

function teamsResponse(team: { id: string; name: string }): Response {
  return new Response(JSON.stringify({ code: '00000', msg: 'success', result: [team] }), {
    headers: { 'content-type': 'application/json' },
  });
}

/** 只拦截蓝湖 API 请求，MCP 客户端访问本地 server 的请求继续走真实 fetch */
function stubLanhuFetch(handler: (request: Request) => Promise<Response> | Response) {
  const realFetch = globalThis.fetch.bind(globalThis);
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (new URL(request.url).hostname !== 'lanhuapp.com') return realFetch(input, init);
    return handler(request);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function lanhuRequests(fetchMock: ReturnType<typeof vi.fn>): Request[] {
  return fetchMock.mock.calls
    .map(([input, init]) =>
      input instanceof Request ? input : new Request(input as RequestInfo, init as RequestInit),
    )
    .filter((request) => new URL(request.url).hostname === 'lanhuapp.com');
}

async function callDownload(output: 'path' | 'resource'): Promise<any> {
  if (!client) throw new Error('client not connected');
  return client.callTool({
    name: 'downloadDesignImage',
    arguments: { project_id: projectId, image_id: imageId, output },
  });
}

describe('startHttpServer', () => {
  it('通过 HTTP 提供 MCP，输出文件返回可下载 URL，/files/* 能取到文件', async () => {
    handle = await startHttpServer({ port: 0 });
    const baseUrl = handle.url.replace(/\/mcp$/, '');
    enableHttpFileOutput(baseUrl);

    await connect(handle.url);
    const result = await callDownload('path');
    const text = result.content[0].text as string;

    expect(text).toMatch(new RegExp(`^已生成文件: ${baseUrl}/files/[0-9a-f-]+\\.png$`));
    const fileUrl = text.slice('已生成文件: '.length);

    const response = await fetch(fileUrl);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('content-security-policy')).toBe("script-src 'none'");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));

    const head = await fetch(fileUrl, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.headers.get('content-length')).toBe('3');

    const missing = await fetch(`${baseUrl}/files/${crypto.randomUUID()}.png`);
    expect(missing.status).toBe(404);
  });

  it('未配置 --public-url 时返回 <server-url> 占位符', async () => {
    handle = await startHttpServer({ port: 0 });
    enableHttpFileOutput();
    await connect(handle.url);

    const result = await callDownload('path');
    expect(result.content[0].text).toMatch(/^已生成文件: <server-url>\/files\/[0-9a-f-]+\.png$/);
  });

  it('output=resource 时返回 MCP 资源内容块', async () => {
    handle = await startHttpServer({ port: 0 });
    await connect(handle.url);

    const result = await callDownload('resource');
    expect(result.content).toHaveLength(1);
    expect(result.content[0]).toMatchObject({
      type: 'resource',
      resource: {
        mimeType: 'image/png',
        blob: Buffer.from([1, 2, 3]).toString('base64'),
      },
    });
  });

  it('配置 token 时要求 Authorization: Bearer', async () => {
    handle = await startHttpServer({ port: 0, token: 'secret' });
    const baseUrl = handle.url.replace(/\/mcp$/, '');

    const unauthorized = await fetch(handle.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers.get('www-authenticate')).toBe('Bearer');

    const fileWithoutToken = await fetch(`${baseUrl}/files/${crypto.randomUUID()}.png`);
    expect(fileWithoutToken.status).toBe(401);

    const connected = await connect(handle.url, { Authorization: 'Bearer secret' });
    const { tools } = await connected.listTools();
    expect(tools.length).toBeGreaterThan(0);

    const fileWithToken = await fetch(`${baseUrl}/files/${crypto.randomUUID()}.png`, {
      headers: { Authorization: 'Bearer secret' },
    });
    expect(fileWithToken.status).toBe(404);
  });

  it('/axure/* 托管文档缓存目录', async () => {
    const name = `${crypto.randomUUID()}.json`;
    await mkdir(documentStoreDir(), { recursive: true });
    await writeFile(path.join(documentStoreDir(), name), '{"ok":true}');
    handle = await startHttpServer({ port: 0 });
    const baseUrl = handle.url.replace(/\/mcp$/, '');

    try {
      const response = await fetch(`${baseUrl}/axure/${name}`);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('{"ok":true}');
      expect(response.headers.get('content-security-policy')).toBe("script-src 'none'");

      const missing = await fetch(`${baseUrl}/axure/${crypto.randomUUID()}.json`);
      expect(missing.status).toBe(404);
    } finally {
      await rm(path.join(documentStoreDir(), name), { force: true });
    }
  });

  it('配置 token 时 /axure/* 同样需要 Authorization: Bearer', async () => {
    const name = `${crypto.randomUUID()}.json`;
    await mkdir(documentStoreDir(), { recursive: true });
    await writeFile(path.join(documentStoreDir(), name), '{"ok":true}');
    handle = await startHttpServer({ port: 0, token: 'secret' });
    const baseUrl = handle.url.replace(/\/mcp$/, '');

    try {
      const unauthorized = await fetch(`${baseUrl}/axure/${name}`);
      expect(unauthorized.status).toBe(401);

      const authorized = await fetch(`${baseUrl}/axure/${name}`, {
        headers: { Authorization: 'Bearer secret' },
      });
      expect(authorized.status).toBe(200);
      expect(await authorized.text()).toBe('{"ok":true}');
    } finally {
      await rm(path.join(documentStoreDir(), name), { force: true });
    }
  });

  it('--no-cookie 且没有可用 Cookie 时报错提示客户端在请求头中携带', async () => {
    handle = await startHttpServer({ port: 0, noCookie: true });
    await connect(handle.url);

    const result: any = await client!.callTool({ name: 'listTeams', arguments: {} });

    expect(result.isError).toBe(true);
    expect((result.content[0] as { text: string }).text).toContain('X-Lanhu-Cookie');
  });

  it('--no-cookie 时 X-Lanhu-Cookie 透传为工具请求的 Cookie 头', async () => {
    const fetchMock = stubLanhuFetch(() => teamsResponse({ id: 'team-a', name: '团队A' }));
    configureCacheTtl(0);
    handle = await startHttpServer({ port: 0, noCookie: true });
    await connect(handle.url, { [LANHU_COOKIE_HEADER]: 'cookie-a' });

    const result: any = await client!.callTool({ name: 'listTeams', arguments: {} });

    expect(result.isError).not.toBe(true);
    expect(result.content[0].text).toContain('团队A');
    expect(lanhuRequests(fetchMock)[0]?.headers.get('cookie')).toBe('cookie-a');
  });

  it('--no-cookie 并发请求各用各的 Cookie，互不串号', async () => {
    const fetchMock = stubLanhuFetch(async (request) => {
      const cookie = request.headers.get('cookie');
      // 先发的请求后返回，确保响应交错时仍各自隔离
      await new Promise((resolve) => setTimeout(resolve, cookie === 'cookie-a' ? 30 : 5));
      return teamsResponse(
        cookie === 'cookie-a' ? { id: 'team-a', name: '团队A' } : { id: 'team-b', name: '团队B' },
      );
    });
    configureCacheTtl(0);
    handle = await startHttpServer({ port: 0, noCookie: true });

    const [clientA, clientB] = await Promise.all([
      connectRaw(handle.url, { [LANHU_COOKIE_HEADER]: 'cookie-a' }),
      connectRaw(handle.url, { [LANHU_COOKIE_HEADER]: 'cookie-b' }),
    ]);
    try {
      const [resultA, resultB] = await Promise.all([
        clientA.callTool({ name: 'listTeams', arguments: {} }),
        clientB.callTool({ name: 'listTeams', arguments: {} }),
      ]);

      expect((resultA as any).content[0].text).toContain('团队A');
      expect((resultB as any).content[0].text).toContain('团队B');
      expect(
        lanhuRequests(fetchMock)
          .map((request) => request.headers.get('cookie'))
          .sort(),
      ).toEqual(['cookie-a', 'cookie-b']);
    } finally {
      await clientA.close();
      await clientB.close();
    }
  });
});
