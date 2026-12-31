import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadDesignImage } from '../../lanhu/asset/download';
import { configureScreenshotAllowlist } from '../../lanhu/compare/raster';
import { loadDesignTree } from '../../lanhu/design/load';
import type { SketchLayerNode } from '../../lanhu/design/tree';
import { createServer } from '../../server';
import { disableHttpFileOutput, enableHttpFileOutput } from '../../tool-result';

vi.mock('../../lanhu/design/load', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lanhu/design/load')>();
  return { ...actual, loadDesignTree: vi.fn() };
});
vi.mock('../../lanhu/asset/download', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lanhu/asset/download')>();
  return { ...actual, downloadDesignImage: vi.fn() };
});

const mockedLoad = vi.mocked(loadDesignTree);
const mockedDownload = vi.mocked(downloadDesignImage);

const projectId = '00000000-0000-4000-8000-000000000001';
const imageId = '00000000-0000-4000-8000-000000000002';

const tree: SketchLayerNode = {
  id: 'root',
  name: '画板',
  left: 0,
  top: 0,
  width: 100,
  height: 50,
  level: 0,
  children: [
    {
      id: 'btn',
      name: '按钮\\|图标',
      type: 'shape',
      left: 10,
      top: 10,
      width: 20,
      height: 10,
      level: 1,
      children: [],
    },
  ],
};

type Pixel = [number, number, number, number];
const WHITE: Pixel = [255, 255, 255, 255];
const RED: Pixel = [255, 0, 0, 255];

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'swan-lake-compare-tool-'));
  tempDirs.push(dir);
  return dir;
}

async function png(
  width: number,
  height: number,
  paint: (x: number, y: number) => Pixel,
): Promise<Buffer> {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = paint(x, y);
      const index = (y * width + x) * 4;
      data[index] = r;
      data[index + 1] = g;
      data[index + 2] = b;
      data[index + 3] = a;
    }
  }
  return sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

function accentPng(width: number, height: number): Promise<Buffer> {
  return png(width, height, (x, y) => (x >= 10 && x < 30 && y >= 10 && y < 20 ? RED : WHITE));
}

function mockDesign(design: Buffer): void {
  mockedLoad.mockResolvedValue({
    info: {},
    version: { url: 'https://example.com/board.png' },
    tree,
  } as never);
  mockedDownload.mockResolvedValue({
    data: design.buffer.slice(
      design.byteOffset,
      design.byteOffset + design.byteLength,
    ) as ArrayBuffer,
    format: 'png',
    mimeType: 'image/png',
    url: 'https://example.com/board.png',
  });
}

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
  client = await connectClient();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  configureScreenshotAllowlist();
  disableHttpFileOutput();
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function callTool(args: Record<string, unknown>): Promise<any> {
  return client.callTool({ name: 'compareDesignImage', arguments: args });
}

function textOf(result: any): string {
  return result.content
    .filter((block: { type: string }) => block.type === 'text')
    .map((block: { text: string }) => block.text)
    .join('\n');
}

function imageOf(result: any): { type: 'image'; data: string } {
  return result.content.find((block: { type: string }) => block.type === 'image');
}

describe('compareDesignImageTool', () => {
  it('返回摘要、区域归属和差异图', async () => {
    mockDesign(await png(200, 100, () => WHITE));
    const screenshot = await accentPng(100, 50);

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      screenshot_base64: screenshot.toString('base64'),
    });

    const text = textOf(result);
    expect(text).toContain('## 对比摘要');
    expect(text).toContain('差异区域 Top');
    expect(text).toContain('按钮\\\\\\|图标');
    expect(text).toContain('lid=btn');
    expect(
      result.content.find((block: { text?: string }) => block.text?.startsWith('```text')),
    ).toBeDefined();

    const image = imageOf(result);
    expect(image.type).toBe('image');
    const diff = Buffer.from(image.data, 'base64');
    const meta = await sharp(diff).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(100);
    expect(meta.height).toBe(50);
  });

  it('相同图片差异为 0', async () => {
    const design = await png(200, 100, () => WHITE);
    mockDesign(design);

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      screenshot_base64: design.toString('base64'),
    });

    expect(result.content[0].text).toContain('0.00%');
  });

  it('读取本地绝对路径截图', async () => {
    mockDesign(await png(200, 100, () => WHITE));
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'shot.png');
    await writeFile(filePath, await accentPng(100, 50));

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      screenshot_path: filePath,
    });

    expect(textOf(result)).toContain('来源 path');
    expect(imageOf(result).type).toBe('image');
  });

  it('读取远程 URL 截图并标记来源 url', async () => {
    configureScreenshotAllowlist('127.0.0.1');
    mockDesign(await png(200, 100, () => WHITE));
    const shot = await accentPng(100, 50);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array(shot))),
    );

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      screenshot_url: 'http://127.0.0.1/shot.png',
    });

    expect(textOf(result)).toContain('来源 url');
    expect(imageOf(result).type).toBe('image');
  });

  it('HTTP 模式下 screenshot_path 运行时拦截并报错', async () => {
    mockDesign(await png(200, 100, () => WHITE));
    enableHttpFileOutput();

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      screenshot_path: '/tmp/shot.png',
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('screenshot_url');
    expect(result.content[0].text).toContain('screenshot_base64');
  });

  it('output=resource 时返回 MCP 资源内容块', async () => {
    mockDesign(await png(200, 100, () => WHITE));

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      screenshot_base64: (await accentPng(100, 50)).toString('base64'),
      output: 'resource',
    });

    expect(result.content.some((block: { type: string }) => block.type === 'resource')).toBe(true);
  });

  it('output=path 时写入临时文件并返回路径', async () => {
    mockDesign(await png(200, 100, () => WHITE));

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      screenshot_base64: (await accentPng(100, 50)).toString('base64'),
      output: 'path',
    });

    const text = result.content
      .map((block: { text?: string }) => block.text ?? '')
      .find((value: string) => value.startsWith('已生成文件: '));
    if (!text) throw new Error('未返回文件路径');
    const filePath = text.slice('已生成文件: '.length);
    expect(filePath).toMatch(/[/\\]swan-lake[/\\]file[/\\][0-9a-f-]+\.png$/);

    try {
      const meta = await sharp(await readFile(filePath)).metadata();
      expect(meta.format).toBe('png');
    } finally {
      await rm(filePath, { force: true });
    }
  });

  it('同时传 path 和 base64 时报错', async () => {
    mockDesign(await png(200, 100, () => WHITE));

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      screenshot_path: '/tmp/shot.png',
      screenshot_base64: 'aGVsbG8=',
    });

    expect(result.isError).toBe(true);
    expect(result.content[0]).toEqual({
      type: 'text',
      text: '# 工具执行异常\n\n必须且只能传入 screenshot_path、screenshot_base64 或 screenshot_url 之一',
    });
  });

  it('都不传时报错', async () => {
    mockDesign(await png(200, 100, () => WHITE));

    const result = await callTool({ project_id: projectId, image_id: imageId });

    expect(result.content[0].text).toContain('必须且只能传入');
  });

  it('尺寸不一致时按宽度对齐、顶部对齐，并给出提醒', async () => {
    mockDesign(await png(200, 100, () => WHITE));
    const screenshot = await png(100, 100, () => WHITE);

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      screenshot_base64: screenshot.toString('base64'),
    });

    const notices = textOf(result);
    expect(notices).toContain('## 提示');
    expect(notices).toContain('推荐传入与设计图等宽的截图');
    expect(notices).toContain('仅对比顶部 50px');
  });

  it('截图与设计图等宽时不再缩放，也没有尺寸提醒', async () => {
    mockDesign(await accentPng(200, 100));

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      screenshot_base64: (await accentPng(200, 100)).toString('base64'),
    });

    expect(result.content[0].text).toContain('0.00%');
    expect(textOf(result)).not.toContain('## 提示');
  });

  it('截图更高时只对比顶部公共高度，底部不计入差异', async () => {
    mockDesign(await accentPng(100, 50));
    const taller = await png(100, 80, (x, y) =>
      y >= 60 ? RED : x >= 10 && x < 30 && y >= 10 && y < 20 ? RED : WHITE,
    );

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      screenshot_base64: taller.toString('base64'),
    });

    const notices = textOf(result);
    expect(result.content[0].text).toContain('0.00%');
    expect(notices).toContain('仅对比顶部 50px');
    expect(notices).toContain('截图底部 30px 未参与对比');
  });

  it('ignore_regions 可排除动态区域', async () => {
    mockDesign(await png(200, 100, () => WHITE));

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      screenshot_base64: (await accentPng(100, 50)).toString('base64'),
      ignore_regions: [{ x: 10, y: 10, width: 20, height: 10 }],
    });

    expect(result.content[0].text).toContain('0.00%');
  });

  it('与真实设计图联动：相同内容差异为 0', async () => {
    const board = await readFile(new URL('../../../mocks/FigmaCover.png', import.meta.url));
    const meta = await sharp(board).metadata();
    if (!meta.width || !meta.height) throw new Error('mock 图缺少尺寸');

    mockedLoad.mockResolvedValue({
      info: {},
      version: { url: 'https://example.com/board.png' },
      tree: {
        id: 'root',
        left: 0,
        top: 0,
        width: Math.round(meta.width / 2),
        height: Math.round(meta.height / 2),
        level: 0,
        children: [],
      },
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
      screenshot_base64: board.toString('base64'),
    });

    expect(result.content[0].text).toContain('0.00%');
  });
});
