import { readFile, rm } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadDesignImage } from '../../lanhu/asset/download';
import { loadDesignTree } from '../../lanhu/design/load';
import { createServer } from '../../server';

vi.mock('../../lanhu/design/load', () => ({ loadDesignTree: vi.fn() }));
vi.mock('../../lanhu/asset/download', () => ({ downloadDesignImage: vi.fn() }));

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

async function connectClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function callTool(args: Record<string, unknown>, client: Client): Promise<any> {
  return client.callTool({ name: 'downloadDesignImage', arguments: args });
}

let client: Client;

beforeEach(async () => {
  vi.clearAllMocks();
  mockedLoad.mockResolvedValue({
    info: {},
    version: { url: boardUrl },
    tree: { id: 'root', level: 0, width: 100, height: 100, children: [] },
  } as never);
  mockedDownload.mockResolvedValue(pngAsset);
  client = await connectClient();
});

describe('downloadDesignImageTool', () => {
  it('默认返回 1x PNG 图片', async () => {
    const result = await callTool({ project_id: projectId, image_id: imageId }, client);

    expect(result.content).toEqual([
      {
        type: 'image',
        data: Buffer.from([1, 2, 3]).toString('base64'),
        mimeType: 'image/png',
      },
    ]);
    expect(mockedDownload).toHaveBeenCalledWith(boardUrl, { designWidth: 100 }, 1);
  });

  it('scale 透传给下载层', async () => {
    await callTool({ project_id: projectId, image_id: imageId, scale: 2 }, client);

    expect(mockedDownload).toHaveBeenCalledWith(boardUrl, { designWidth: 100 }, 2);
  });

  it('output=path 时写入临时文件并返回本地路径', async () => {
    const result = await callTool(
      { project_id: projectId, image_id: imageId, output: 'path' },
      client,
    );

    const text = result.content[0].text as string;
    expect(text).toMatch(/^已生成文件: /);
    const filePath = text.slice('已生成文件: '.length);
    expect(filePath).toMatch(/[/\\]swan-lake[/\\]file[/\\][0-9a-f-]+\.png$/);

    try {
      expect(await readFile(filePath)).toEqual(Buffer.from([1, 2, 3]));
    } finally {
      await rm(filePath, { force: true });
    }
  });

  it('output=resource 时返回 MCP 资源内容块', async () => {
    const result = await callTool(
      { project_id: projectId, image_id: imageId, output: 'resource' },
      client,
    );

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

  it('画板缺少原图 URL 时返回错误文本', async () => {
    mockedLoad.mockResolvedValue({ info: {}, version: {}, tree: {} } as never);

    const result = await callTool({ project_id: projectId, image_id: imageId }, client);

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: 'text', text: '# 工具执行异常\n\n画板缺少原图 URL' }]);
    expect(mockedDownload).not.toHaveBeenCalled();
  });
});
