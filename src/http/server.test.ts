import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadDesignImage } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { documentStoreDir } from '../lanhu/document/store';
import { disableHttpFileOutput, enableHttpFileOutput } from '../tool-result';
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
  vi.clearAllMocks();
  if (savedCookie === undefined) delete process.env.LANHU_COOKIE;
  else process.env.LANHU_COOKIE = savedCookie;
});

async function connect(url: string, headers?: Record<string, string>): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: headers ? { headers } : undefined,
  });
  const connected = new Client({ name: 'test-client', version: '0.0.0' });
  await connected.connect(transport);
  client = connected;
  return connected;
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
});
