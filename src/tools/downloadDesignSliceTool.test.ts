import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadDesignSlice } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import { createServer } from '../server';
import { writeTempAsset } from '../utils/assetOutput';

vi.mock('../lanhu/design/load', () => ({ loadDesignTree: vi.fn() }));
vi.mock('../lanhu/asset/download', () => ({ downloadDesignSlice: vi.fn() }));
vi.mock('../utils/assetOutput', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/assetOutput')>();
  return {
    ...actual,
    writeTempAsset: vi.fn(async (fileName: string) => `/tmp/swan-lake/${fileName}`),
  };
});

const mockedLoad = vi.mocked(loadDesignTree);
const mockedDownloadSlice = vi.mocked(downloadDesignSlice);
const mockedWrite = vi.mocked(writeTempAsset);

const projectId = '00000000-0000-4000-8000-000000000001';
const imageId = '00000000-0000-4000-8000-000000000002';

const pngAsset = {
  data: new Uint8Array([1, 2, 3]).buffer,
  format: 'png' as const,
  mimeType: 'image/png',
  url: 'https://example.com/a.png',
};
const svgAsset = {
  data: new TextEncoder().encode('<svg/>').buffer as ArrayBuffer,
  format: 'svg' as const,
  mimeType: 'image/svg+xml',
  url: 'https://example.com/b.svg',
};

const pngSlice = {
  id: 'a',
  level: 1,
  children: [],
  width: 10,
  height: 10,
  image: { isNew: true, imageUrl: pngAsset.url },
};
const svgSlice = {
  id: 'b',
  level: 1,
  children: [],
  width: 10,
  height: 10,
  image: { isNew: true, svgUrl: svgAsset.url },
};
const plainLayer = { id: 'c', level: 1, children: [], width: 10, height: 10 };

const tree = {
  id: 'root',
  level: 0,
  width: 100,
  height: 100,
  children: [pngSlice, svgSlice, plainLayer],
};

async function connectClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

let client: Client;

beforeEach(async () => {
  vi.clearAllMocks();
  mockedLoad.mockResolvedValue({
    info: {},
    version: { url: 'https://example.com/board.png' },
    document: { sliceScale: 4 },
    tree,
  } as never);
  mockedDownloadSlice.mockImplementation(async (image) => (image?.imageUrl ? pngAsset : svgAsset));
  client = await connectClient();
});

function callTool(args: Record<string, unknown>): Promise<any> {
  return client.callTool({ name: 'downloadDesignSlice', arguments: args });
}

describe('downloadDesignSliceTool', () => {
  it('批量下载切图，PNG 返回图片、SVG 返回源码文本', async () => {
    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['a', 'b'],
    });

    expect(result.content).toEqual([
      {
        type: 'image',
        data: Buffer.from([1, 2, 3]).toString('base64'),
        mimeType: 'image/png',
      },
      { type: 'text', text: 'b\n```svg\n<svg/>\n```' },
    ]);
    expect(mockedDownloadSlice).toHaveBeenCalledTimes(2);
    expect(mockedDownloadSlice).toHaveBeenCalledWith(pngSlice.image, 'png', 2, {
      designWidth: 10,
      sliceScale: 4,
    });
    expect(mockedDownloadSlice).toHaveBeenCalledWith(svgSlice.image, 'png', 2, {
      designWidth: 10,
      sliceScale: 4,
    });
  });

  it('octet-stream 响应头不影响分支：SVG 走源码文本，PNG 走图片', async () => {
    mockedDownloadSlice.mockImplementation(async (image) =>
      image?.svgUrl
        ? { ...svgAsset, mimeType: 'application/octet-stream' }
        : { ...pngAsset, mimeType: 'application/octet-stream' },
    );

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['a', 'b'],
    });

    expect(result.content).toEqual([
      {
        type: 'image',
        data: Buffer.from([1, 2, 3]).toString('base64'),
        mimeType: 'application/octet-stream',
      },
      { type: 'text', text: 'b\n```svg\n<svg/>\n```' },
    ]);
  });

  it('部分图层失败时返回成功切图和失败清单', async () => {
    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['a', 'missing', 'c'],
    });

    expect(result.content).toEqual([
      {
        type: 'image',
        data: Buffer.from([1, 2, 3]).toString('base64'),
        mimeType: 'image/png',
      },
      {
        type: 'text',
        text: '## 提示\n- 图层 missing 处理失败：未找到图层\n- 图层 c 处理失败：图层不是切图',
      },
    ]);
  });

  it('全部图层失败时只返回失败清单', async () => {
    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['missing'],
    });

    expect(result.content).toEqual([
      { type: 'text', text: '## 提示\n- 图层 missing 处理失败：未找到图层' },
    ]);
    expect(mockedDownloadSlice).not.toHaveBeenCalled();
  });

  it('请求命中重复 id 时按图层返回失败', async () => {
    const duplicate = { ...pngSlice };
    mockedLoad.mockResolvedValue({
      info: {},
      version: { url: 'https://example.com/board.png' },
      document: { sliceScale: 4 },
      tree: { ...tree, children: [pngSlice, duplicate] },
    } as never);

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['a'],
    });

    expect(result.content[0]?.type).toBe('text');
    expect(result.content[0].text).toContain('图层 a 处理失败：图层 id 重复，无法确定目标');
    expect(mockedDownloadSlice).not.toHaveBeenCalled();
  });

  it('按 scale 透传给下载层', async () => {
    await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['a'],
      scale: 1,
    });

    expect(mockedDownloadSlice).toHaveBeenCalledWith(pngSlice.image, 'png', 1, {
      designWidth: 10,
      sliceScale: 4,
    });
  });

  it('output=path 时写入临时命名空间并返回本地路径', async () => {
    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['a', 'b'],
      output: 'path',
    });

    expect(result.content).toEqual([
      { type: 'text', text: `a: /tmp/swan-lake/slice-${imageId}-a-2x.png` },
      { type: 'text', text: `b: /tmp/swan-lake/slice-${imageId}-b-2x.svg` },
    ]);
    expect(mockedWrite).toHaveBeenCalledTimes(2);
    expect(mockedWrite).toHaveBeenCalledWith(
      `slice-${imageId}-a-2x.png`,
      expect.objectContaining({ mimeType: 'image/png' }),
    );
  });
});
