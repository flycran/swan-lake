import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadDesignImage } from '../lanhu/asset/download';
import { loadDesignTree } from '../lanhu/design/load';
import type { SketchLayerNode } from '../lanhu/design/tree';
import { createServer } from '../server';

vi.mock('../lanhu/design/load', () => ({ loadDesignTree: vi.fn() }));
vi.mock('../lanhu/asset/download', () => ({ downloadDesignImage: vi.fn() }));

const mockedLoad = vi.mocked(loadDesignTree);
const mockedDownload = vi.mocked(downloadDesignImage);

const projectId = '00000000-0000-4000-8000-000000000001';
const imageId = '00000000-0000-4000-8000-000000000002';

async function connectClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

async function artboardPng(): Promise<ArrayBuffer> {
  const png = await sharp({
    create: { width: 4, height: 4, channels: 3, background: { r: 18, g: 35, b: 55 } },
  })
    .png()
    .toBuffer();
  return png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer;
}

interface ToolResultLike {
  content: Array<{ type: string; text?: string }>;
}

let client: Client;

beforeEach(async () => {
  vi.clearAllMocks();
  client = await connectClient();
});

describe('runDesignRuntimeTool', () => {
  it('console.crop 返回带 lid 与几何描述的截图', async () => {
    const tree: SketchLayerNode = {
      id: 'root',
      parentID: null,
      type: 'frame',
      left: 0,
      top: 0,
      width: 4,
      height: 4,
      level: 0,
      children: [
        {
          id: 'child',
          parentID: 'root',
          type: 'shape',
          left: 1,
          top: 1,
          width: 2,
          height: 2,
          level: 1,
          children: [],
        },
      ],
    };
    mockedLoad.mockResolvedValue({
      info: {},
      version: { url: 'https://lanhu.example.test/board.png' },
      tree,
    } as never);
    mockedDownload.mockResolvedValue({
      data: await artboardPng(),
      mimeType: 'image/png',
      url: 'https://lanhu.example.test/board.png',
    });

    const result = (await client.callTool({
      name: 'runDesignRuntime',
      arguments: {
        project_id: projectId,
        image_id: imageId,
        code: 'console.crop(document.querySelector(\'[lid="child"]\'));',
      },
    })) as ToolResultLike;
    const textBlocks = result.content
      .filter((block) => block.type === 'text')
      .map((block) => (block.type === 'text' ? block.text : ''));
    console.log('TEXT', textBlocks);
    const imageBlocks = result.content.filter((block) => block.type === 'image');

    expect(imageBlocks).toHaveLength(1);
    expect(textBlocks.join('\n')).toContain('lid=child');
    expect(textBlocks.join('\n')).toContain('绝对坐标=(1, 1)');
    expect(textBlocks.join('\n')).toContain('大小=2x2');
  });
});
