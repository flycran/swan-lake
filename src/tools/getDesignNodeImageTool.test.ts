import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cropLayers } from '../lanhu/asset/crop';
import { downloadDesignImage } from '../lanhu/asset/download';
import { convertDesignSource } from '../lanhu/design/convert';
import { loadDesignTree } from '../lanhu/design/load';
import { buildLayerTree, flattenLayerTree } from '../lanhu/design/tree';
import { createServer } from '../server';

vi.mock('../lanhu/design/load', () => ({ loadDesignTree: vi.fn() }));
vi.mock('../lanhu/asset/download', () => ({ downloadDesignImage: vi.fn() }));
vi.mock('../lanhu/asset/crop', () => ({ cropLayers: vi.fn() }));

const mockedLoad = vi.mocked(loadDesignTree);
const mockedDownload = vi.mocked(downloadDesignImage);
const mockedCrop = vi.mocked(cropLayers);

const projectId = '00000000-0000-4000-8000-000000000001';
const imageId = '00000000-0000-4000-8000-000000000002';
const nodeId = 'node-1';

const tree = { id: 'root', level: 0, width: 100, height: 100, children: [] };

async function connectClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function mockCropSuccess(): void {
  mockedLoad.mockResolvedValue({
    info: {},
    version: { url: 'https://example.com/board.png' },
    tree,
  } as never);
  mockedDownload.mockResolvedValue({
    data: new Uint8Array([1, 2, 3]).buffer,
    mimeType: 'image/png',
    url: 'https://example.com/board.png',
  });
  mockedCrop.mockResolvedValue([
    { lid: nodeId, data: Buffer.from([1, 2, 3]), mimeType: 'image/png', width: 10, height: 20 },
  ]);
}

let client: Client;

beforeEach(async () => {
  vi.clearAllMocks();
  mockCropSuccess();
  client = await connectClient();
});

function callTool(args: Record<string, unknown>): Promise<any> {
  return client.callTool({ name: 'getDesignNodeImage', arguments: args });
}

describe('getDesignNodeImageTool', () => {
  it('从底图截取指定图层并返回 PNG', async () => {
    const result = await callTool({ project_id: projectId, image_id: imageId, lid: nodeId });

    expect(result.content).toEqual([
      { type: 'image', data: Buffer.from([1, 2, 3]).toString('base64'), mimeType: 'image/png' },
    ]);
    expect(mockedDownload).toHaveBeenCalledWith('https://example.com/board.png');
    expect(mockedCrop).toHaveBeenCalledWith(expect.any(Buffer), tree, [nodeId]);
  });

  it('画板缺少原图 URL 时返回错误文本', async () => {
    mockedLoad.mockResolvedValue({
      info: {},
      version: {},
      tree,
    } as never);

    const result = await callTool({ project_id: projectId, image_id: imageId, lid: nodeId });

    expect(result.content[0]).toEqual({ type: 'text', text: '画板缺少原图 URL' });
    expect(mockedDownload).not.toHaveBeenCalled();
  });

  it('截取失败时返回错误文本', async () => {
    mockedCrop.mockRejectedValue(new Error('未找到图层：node-1'));

    const result = await callTool({ project_id: projectId, image_id: imageId, lid: nodeId });

    expect(result.content[0]).toEqual({ type: 'text', text: '未找到图层：node-1' });
  });

  it('未返回截取结果时返回错误文本', async () => {
    mockedCrop.mockResolvedValue([]);

    const result = await callTool({ project_id: projectId, image_id: imageId, lid: nodeId });

    expect(result.content[0]).toEqual({ type: 'text', text: `未能截取图层：${nodeId}` });
  });

  it('与真实裁图实现联动，返回尺寸正确的 PNG', async () => {
    const actual =
      await vi.importActual<typeof import('../lanhu/asset/crop')>('../lanhu/asset/crop');
    mockedCrop.mockImplementation(actual.cropLayers);

    const board = readFileSync(new URL('../../mocks/FigmaCover.png', import.meta.url));
    const root = buildLayerTree(
      convertDesignSource(
        JSON.parse(readFileSync(new URL('../../mocks/figma_json.json', import.meta.url), 'utf8')),
        'd2c-figma',
      ),
    );
    const layer = flattenLayerTree(root).find(
      (node) =>
        node !== root &&
        node.id !== undefined &&
        (node.width ?? 0) > 0 &&
        (node.height ?? 0) > 0 &&
        (node.left ?? 0) >= 0 &&
        (node.top ?? 0) >= 0,
    );
    if (!layer?.id) throw new Error('mock 设计源缺少可截取图层');

    mockedLoad.mockResolvedValue({
      info: {},
      version: { url: 'https://example.com/board.png' },
      tree: root,
    } as never);
    mockedDownload.mockResolvedValue({
      data: board.buffer.slice(
        board.byteOffset,
        board.byteOffset + board.byteLength,
      ) as ArrayBuffer,
      mimeType: 'image/png',
      url: 'https://example.com/board.png',
    });

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lid: layer.id,
    });

    expect(result.content[0]?.type).toBe('image');
    const png = Buffer.from(result.content[0].data, 'base64');
    const meta = await sharp(png).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBeGreaterThan(0);
    expect(meta.height).toBeGreaterThan(0);
  });
});
