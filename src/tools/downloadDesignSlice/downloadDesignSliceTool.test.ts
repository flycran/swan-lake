import { readFile, rm } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadDesignSlice } from '../../lanhu/asset/download';
import { loadDesignTree } from '../../lanhu/design/load';
import { createServer } from '../../server';

vi.mock('../../lanhu/design/load', () => ({ loadDesignTree: vi.fn() }));
vi.mock('../../lanhu/asset/download', () => ({ downloadDesignSlice: vi.fn() }));

const mockedLoad = vi.mocked(loadDesignTree);
const mockedDownloadSlice = vi.mocked(downloadDesignSlice);

const projectId = '00000000-0000-4000-8000-000000000001';
const imageId = '00000000-0000-4000-8000-000000000002';

const pngAsset = {
  data: new Uint8Array([1, 2, 3]).buffer,
  format: 'png' as const,
  mimeType: 'image/png' as const,
  url: 'https://example.com/a.png',
};
const svgAsset = {
  data: new TextEncoder().encode('<svg/>').buffer as ArrayBuffer,
  format: 'svg' as const,
  mimeType: 'image/svg+xml' as const,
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
      { type: 'text', text: 'b' },
      { type: 'text', text: '```svg\n<svg/>\n```' },
    ]);
    expect(mockedDownloadSlice).toHaveBeenCalledTimes(2);
    expect(mockedDownloadSlice).toHaveBeenCalledWith(pngSlice.image, 'png', { designWidth: 10 }, 2);
    expect(mockedDownloadSlice).toHaveBeenCalledWith(svgSlice.image, 'png', { designWidth: 10 }, 2);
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
      { type: 'text', text: 'b' },
      { type: 'text', text: '```svg\n<svg/>\n```' },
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

    expect(mockedDownloadSlice).toHaveBeenCalledWith(pngSlice.image, 'png', { designWidth: 10 }, 1);
  });

  it('下载失败时按图层返回提示，不影响其它图层', async () => {
    mockedDownloadSlice.mockImplementation(async (image) => {
      if (image?.imageUrl) throw new Error('下载失败');
      return svgAsset;
    });

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['a', 'b'],
    });

    expect(result.content).toEqual([
      { type: 'text', text: 'b' },
      { type: 'text', text: '```svg\n<svg/>\n```' },
      { type: 'text', text: '## 提示\n- 图层 a 处理失败：下载失败' },
    ]);
  });

  it('format=auto 有 SVG 资源时导出 SVG', async () => {
    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['b'],
      format: 'auto',
    });

    expect(mockedDownloadSlice).toHaveBeenCalledWith(svgSlice.image, 'svg', { designWidth: 10 }, 2);
    expect(result.content).toEqual([
      { type: 'text', text: 'b' },
      { type: 'text', text: '```svg\n<svg/>\n```' },
    ]);
  });

  it('format=auto 无 SVG 资源时按默认 2x 导出 PNG', async () => {
    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['a'],
      format: 'auto',
    });

    expect(mockedDownloadSlice).toHaveBeenCalledWith(pngSlice.image, 'png', { designWidth: 10 }, 2);
    expect(result.content).toEqual([
      {
        type: 'image',
        data: Buffer.from([1, 2, 3]).toString('base64'),
        mimeType: 'image/png',
      },
    ]);
  });

  it('format=auto 混排导出 PNG 图片与 SVG 源码', async () => {
    mockedDownloadSlice.mockImplementation(async (_image, format) =>
      format === 'svg' ? svgAsset : pngAsset,
    );

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['a', 'b'],
      format: 'auto',
    });

    expect(result.content).toEqual([
      {
        type: 'image',
        data: Buffer.from([1, 2, 3]).toString('base64'),
        mimeType: 'image/png',
      },
      { type: 'text', text: 'b' },
      { type: 'text', text: '```svg\n<svg/>\n```' },
    ]);
    expect(mockedDownloadSlice).toHaveBeenNthCalledWith(
      1,
      pngSlice.image,
      'png',
      { designWidth: 10 },
      2,
    );
    expect(mockedDownloadSlice).toHaveBeenNthCalledWith(
      2,
      svgSlice.image,
      'svg',
      { designWidth: 10 },
      2,
    );
  });

  it('省略 lids 时按树顺序导出整张画板的全部切图', async () => {
    const nestedPngSlice = { ...pngSlice, id: 'd' };
    mockedLoad.mockResolvedValue({
      info: {},
      version: { url: 'https://example.com/board.png' },
      tree: {
        ...tree,
        children: [pngSlice, { ...svgSlice, children: [nestedPngSlice] }, plainLayer],
      },
    } as never);

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      format: 'auto',
    });

    expect(mockedDownloadSlice).toHaveBeenCalledTimes(3);
    expect(mockedDownloadSlice).toHaveBeenNthCalledWith(
      1,
      pngSlice.image,
      'png',
      { designWidth: 10 },
      2,
    );
    expect(mockedDownloadSlice).toHaveBeenNthCalledWith(
      2,
      svgSlice.image,
      'svg',
      { designWidth: 10 },
      2,
    );
    expect(mockedDownloadSlice).toHaveBeenNthCalledWith(
      3,
      nestedPngSlice.image,
      'png',
      { designWidth: 10 },
      2,
    );
    expect(result.content).toEqual([
      {
        type: 'image',
        data: Buffer.from([1, 2, 3]).toString('base64'),
        mimeType: 'image/png',
      },
      { type: 'text', text: 'b' },
      { type: 'text', text: '```svg\n<svg/>\n```' },
      {
        type: 'image',
        data: Buffer.from([1, 2, 3]).toString('base64'),
        mimeType: 'image/png',
      },
    ]);
  });

  it('省略 lids 时重复 lid 照常导出，文本行仍写 lid', async () => {
    const duplicate = { ...pngSlice };
    mockedLoad.mockResolvedValue({
      info: {},
      version: { url: 'https://example.com/board.png' },
      tree: { ...tree, children: [pngSlice, duplicate, plainLayer] },
    } as never);

    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      format: 'auto',
      output: 'path',
    });

    const files = result.content.map((block: { text: string }) => {
      const [label, filePath] = block.text.split(': ');
      return { label, filePath };
    });
    expect(files.map((file: { label: string }) => file.label)).toEqual(['a', 'a']);
    expect(mockedDownloadSlice).toHaveBeenCalledTimes(2);

    try {
      for (const file of files) {
        expect(await readFile(file.filePath)).toEqual(Buffer.from([1, 2, 3]));
      }
    } finally {
      await Promise.all(
        files.map((file: { filePath: string }) => rm(file.filePath, { force: true })),
      );
    }
  });

  it('output=resource 时每个切图返回一个资源内容块', async () => {
    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['a', 'b'],
      output: 'resource',
    });

    const labels = result.content
      .filter((block: { type: string }) => block.type === 'text')
      .map((block: { text: string }) => block.text);
    const resources = result.content.filter((block: { type: string }) => block.type === 'resource');
    expect(labels).toEqual(['a', 'b']);
    expect(resources).toHaveLength(2);
    expect(resources[0].resource.mimeType).toBe('image/png');
    expect(resources[1].resource.mimeType).toBe('image/svg+xml');
  });

  it('output=path 时写入临时文件并返回本地路径', async () => {
    const result = await callTool({
      project_id: projectId,
      image_id: imageId,
      lids: ['a', 'b'],
      output: 'path',
    });

    const files = result.content.map((block: { text: string }) => {
      const [label, filePath] = block.text.split(': ');
      return { label, filePath };
    });
    expect(files.map((file: { label: string }) => file.label)).toEqual(['a', 'b']);
    expect(files[0].filePath).toMatch(/[/\\]swan-lake[/\\]file[/\\][0-9a-f-]+\.png$/);
    expect(files[1].filePath).toMatch(/[/\\]swan-lake[/\\]file[/\\][0-9a-f-]+\.svg$/);

    try {
      expect(await readFile(files[0].filePath)).toEqual(Buffer.from([1, 2, 3]));
      expect(await readFile(files[1].filePath, 'utf8')).toBe('<svg/>');
    } finally {
      await Promise.all(
        files.map((file: { filePath: string }) => rm(file.filePath, { force: true })),
      );
    }
  });
});
