import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadDesignImage } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { createServer } from '../server';
import { writeTempAsset } from '../utils/assetOutput';

vi.mock('../lanhu/design/load', () => ({ loadDesignTree: vi.fn() }));
vi.mock('../lanhu/asset/download', () => ({ downloadDesignImage: vi.fn() }));
vi.mock('../utils/assetOutput', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/assetOutput')>();
  return {
    ...actual,
    writeTempAsset: vi.fn(async (fileName: string) => `/tmp/swan-lake/${fileName}`),
  };
});

const mockedLoad = vi.mocked(loadDesignTree);
const mockedDownload = vi.mocked(downloadDesignImage);
const mockedWrite = vi.mocked(writeTempAsset);

const projectId = '00000000-0000-4000-8000-000000000001';
const imageId = '00000000-0000-4000-8000-000000000002';
const boardUrl = 'https://example.com/board.png';

const pngAsset = {
  data: new Uint8Array([1, 2, 3]).buffer,
  format: 'png' as const,
  mimeType: 'image/png',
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
    document: { sliceScale: 4 },
    tree: { id: 'root', level: 0, width: 100, height: 100, children: [] },
  } as never);
  mockedDownload.mockResolvedValue(pngAsset);
  client = await connectClient();
});

describe('downloadDesignImageTool', () => {
  it('默认返回 2x PNG 图片', async () => {
    const result = await callTool({ project_id: projectId, image_id: imageId }, client);

    expect(result.content).toEqual([
      {
        type: 'image',
        data: Buffer.from([1, 2, 3]).toString('base64'),
        mimeType: 'image/png',
      },
    ]);
    expect(mockedDownload).toHaveBeenCalledWith(boardUrl, 2, {
      designWidth: 100,
      sliceScale: 4,
    });
  });

  it('scale 透传给下载层', async () => {
    await callTool({ project_id: projectId, image_id: imageId, scale: 1 }, client);

    expect(mockedDownload).toHaveBeenCalledWith(boardUrl, 1, {
      designWidth: 100,
      sliceScale: 4,
    });
  });

  it('output=path 时写入临时命名空间并返回本地路径', async () => {
    const result = await callTool(
      { project_id: projectId, image_id: imageId, output: 'path' },
      client,
    );

    expect(result.content).toEqual([
      { type: 'text', text: `/tmp/swan-lake/board-${imageId}-2x.png` },
    ]);
    expect(mockedWrite).toHaveBeenCalledWith(
      `board-${imageId}-2x.png`,
      expect.objectContaining({ mimeType: 'image/png' }),
    );
  });

  it('画板缺少原图 URL 时返回错误文本', async () => {
    mockedLoad.mockResolvedValue({ info: {}, version: {}, tree: {} } as never);

    const result = await callTool({ project_id: projectId, image_id: imageId }, client);

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: 'text', text: '# 工具执行异常\n\n画板缺少原图 URL' }]);
    expect(mockedDownload).not.toHaveBeenCalled();
  });
});
