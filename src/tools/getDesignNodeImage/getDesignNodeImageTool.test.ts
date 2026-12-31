import { readFileSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cropLayersBatch } from '../../lanhu/asset/crop';
import { downloadDesignImage } from '../../lanhu/asset/download';
import { convertDesignSource } from '../../lanhu/design/convert';
import { loadDesignTree } from '../../lanhu/design/load';
import { buildLayerTree, flattenLayerTree } from '../../lanhu/design/tree';
import { createServer } from '../../server';

vi.mock('../../lanhu/design/load', () => ({ loadDesignTree: vi.fn() }));
vi.mock('../../lanhu/asset/download', () => ({ downloadDesignImage: vi.fn() }));
vi.mock('../../lanhu/asset/crop', () => ({ cropLayersBatch: vi.fn() }));

const mockedLoad = vi.mocked(loadDesignTree);
const mockedDownload = vi.mocked(downloadDesignImage);
const mockedCrop = vi.mocked(cropLayersBatch);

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

function imageBlock(bytes: number[]): { type: 'image'; data: string; mimeType: 'image/png' } {
  return {
    type: 'image',
    data: Buffer.from(bytes).toString('base64'),
    mimeType: 'image/png',
  };
}

function mockCropSuccess(): void {
  mockedLoad.mockResolvedValue({
    info: {},
    version: { url: 'https://example.com/board.png' },
    tree,
  } as never);
  mockedDownload.mockResolvedValue({
    data: new Uint8Array([1, 2, 3]).buffer,
    format: 'png',
    mimeType: 'image/png',
    url: 'https://example.com/board.png',
  });
  mockedCrop.mockResolvedValue({
    images: [
      {
        lid: nodeId,
        data: Buffer.from([1, 2, 3]),
        mimeType: 'image/png',
        width: 10,
        height: 20,
      },
    ],
    failures: [],
  });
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
    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: [nodeId],
    });

    expect(result.content).toEqual([imageBlock([1, 2, 3])]);
    // 始终从 2x 底图裁剪，避免 1x 底图放大的画质损失
    expect(mockedDownload).toHaveBeenCalledWith(
      'https://example.com/board.png',
      { designWidth: 100 },
      2,
    );
    expect(mockedCrop).toHaveBeenCalledWith(expect.any(Buffer), tree, [nodeId], 2);
  });

  it('批量截取时按输入顺序返回多张 PNG', async () => {
    mockedCrop.mockResolvedValue({
      images: [
        { lid: 'a', data: Buffer.from([1]), mimeType: 'image/png', width: 1, height: 1 },
        { lid: 'b', data: Buffer.from([2]), mimeType: 'image/png', width: 2, height: 2 },
      ],
      failures: [],
    });

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['a', 'b'],
    });

    expect(result.content).toEqual([imageBlock([1]), imageBlock([2])]);
    expect(mockedCrop).toHaveBeenCalledWith(expect.any(Buffer), tree, ['a', 'b'], 2);
  });

  it('部分图层失败时返回成功图片和失败清单', async () => {
    mockedCrop.mockResolvedValue({
      images: [{ lid: 'a', data: Buffer.from([1]), mimeType: 'image/png', width: 1, height: 1 }],
      failures: [{ lid: 'b', reason: '未找到图层' }],
    });

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['a', 'b'],
    });

    expect(result.content).toEqual([
      imageBlock([1]),
      { type: 'text', text: '## 提示\n- 图层 b 处理失败：未找到图层' },
    ]);
  });

  it('全部图层失败时只返回失败清单', async () => {
    mockedCrop.mockResolvedValue({
      images: [],
      failures: [{ lid: nodeId, reason: '未找到图层' }],
    });

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: [nodeId],
    });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      { type: 'text', text: `# 工具执行异常\n\n以下图层处理失败：\n- ${nodeId}：未找到图层` },
    ]);
  });

  it('画板缺少原图 URL 时返回错误文本', async () => {
    mockedLoad.mockResolvedValue({
      info: {},
      version: {},
      tree,
    } as never);

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: [nodeId],
    });

    expect(result.isError).toBe(true);
    expect(result.content[0]).toEqual({ type: 'text', text: '# 工具执行异常\n\n画板缺少原图 URL' });
    expect(mockedDownload).not.toHaveBeenCalled();
  });

  it('底图处理失败时返回错误文本', async () => {
    mockedCrop.mockRejectedValue(new Error('底图尺寸未知'));

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: [nodeId],
    });

    expect(result.isError).toBe(true);
    expect(result.content[0]).toEqual({ type: 'text', text: '# 工具执行异常\n\n底图尺寸未知' });
  });

  it('与真实裁图实现联动，返回尺寸正确的 PNG', async () => {
    const actual =
      await vi.importActual<typeof import('../../lanhu/asset/crop')>('../../lanhu/asset/crop');
    mockedCrop.mockImplementation(actual.cropLayersBatch);

    const board = readFileSync(new URL('../../../mocks/FigmaCover.png', import.meta.url));
    const root = buildLayerTree(
      convertDesignSource(
        JSON.parse(
          readFileSync(new URL('../../../mocks/figma_json.json', import.meta.url), 'utf8'),
        ),
        'd2c-figma',
      ),
    );
    const layers = flattenLayerTree(root)
      .filter(
        (node) =>
          node !== root &&
          node.id !== undefined &&
          (node.width ?? 0) > 0 &&
          (node.height ?? 0) > 0 &&
          (node.left ?? 0) >= 0 &&
          (node.top ?? 0) >= 0,
      )
      .slice(0, 2);
    if (layers.length < 2) throw new Error('mock 设计源缺少可截取图层');
    const lids = layers.map((layer) => layer.id as string);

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
      format: 'png',
      mimeType: 'image/png',
      url: 'https://example.com/board.png',
    });

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids,
    });

    expect(result.content).toHaveLength(2);
    for (const block of result.content) {
      expect(block.type).toBe('image');
      const png = Buffer.from(block.data, 'base64');
      const meta = await sharp(png).metadata();
      expect(meta.format).toBe('png');
      expect(meta.width).toBeGreaterThan(0);
      expect(meta.height).toBeGreaterThan(0);
    }
  });

  it('scale 透传给裁图层', async () => {
    await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: [nodeId],
      scale: 1,
    });

    expect(mockedCrop).toHaveBeenCalledWith(expect.any(Buffer), tree, [nodeId], 1);
  });

  it('output=resource 时返回资源内容块', async () => {
    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: [nodeId],
      output: 'resource',
    });

    const resource = result.content.find((block: { type: string }) => block.type === 'resource');
    expect(resource.resource).toMatchObject({
      mimeType: 'image/png',
      blob: Buffer.from([1, 2, 3]).toString('base64'),
    });
  });

  it('output=path 时写入临时文件并返回本地路径', async () => {
    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: [nodeId],
      output: 'path',
    });

    const [block] = result.content;
    expect(block.type).toBe('text');
    const [label, filePath] = block.text.split(': ');
    expect(label).toBe(nodeId);
    expect(filePath).toMatch(/[/\\]swan-lake[/\\]file[/\\][0-9a-f-]+\.png$/);

    try {
      expect(await readFile(filePath)).toEqual(Buffer.from([1, 2, 3]));
    } finally {
      await rm(filePath, { force: true });
    }
  });
});
