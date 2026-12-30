import { readFile, rm } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiBusinessError } from '../../lanhu/api/client-config';
import type { CodeMetadataNode } from '../../lanhu/codegen/model';
import { createServer } from '../../server';

const { getDesignImageInfoMock, storeSchemaReviseMock, fetchCodeMetadataMock } = vi.hoisted(() => ({
  getDesignImageInfoMock: vi.fn(),
  storeSchemaReviseMock: vi.fn(),
  fetchCodeMetadataMock: vi.fn(),
}));

vi.mock('../../api/sdk.gen', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/sdk.gen')>();
  return {
    ...actual,
    getDesignImageInfo: getDesignImageInfoMock,
    storeSchemaRevise: storeSchemaReviseMock,
  };
});

vi.mock('../../lanhu/api/fetch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lanhu/api/fetch')>();
  return { ...actual, fetchCodeMetadata: fetchCodeMetadataMock };
});

const projectId = '00000000-0000-4000-8000-000000000001';
const imageId = '00000000-0000-4000-8000-000000000002';
const versionId = '00000000-0000-4000-8000-000000000003';
const schemaUrl = 'https://example.test/code-schema.json';

function node(partial: Partial<CodeMetadataNode>): CodeMetadataNode {
  return {
    style: {},
    rowDims: { left: 0, top: 0, width: 0, height: 0 },
    eleName: 'node',
    id: 'node',
    layerId: 'node',
    type: 'lanhublock',
    data: { value: '' },
    uiType: '',
    uiTypeProb: {},
    componentName: 'lanhublock',
    props: { className: 'node' },
    children: [],
    ...partial,
  };
}

const metadata = node({
  layerId: 'root',
  type: 'lanhupage',
  props: {
    className: 'page',
    style: { width: 100, height: 50, backgroundColor: '#fff' },
  },
  children: [
    node({
      layerId: 'title',
      type: 'lanhutext',
      props: {
        className: 'title',
        style: { fontSize: 16, color: '#111' },
        text: '标题',
      },
    }),
  ],
});

async function connectClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function callGenerateDesignCode(client: Client, args: Record<string, unknown> = {}): Promise<any> {
  return client.callTool({
    name: 'generateDesignCode',
    arguments: { project_id: projectId, image_id: imageId, ...args },
  });
}

function textBlocks(result: { content: Array<{ type: string; text?: string }> }): string[] {
  return result.content
    .filter((block) => block.type === 'text' && block.text)
    .map((block) => block.text as string);
}

let client: Client;

beforeEach(async () => {
  vi.clearAllMocks();
  getDesignImageInfoMock.mockResolvedValue({
    data: {
      code: '00000',
      msg: 'success',
      result: { latest_version: versionId },
    },
  });
  storeSchemaReviseMock.mockResolvedValue({
    data: {
      code: '00000',
      msg: 'success',
      data: { data_resource_url: schemaUrl },
    },
  });
  fetchCodeMetadataMock.mockResolvedValue(metadata);
  client = await connectClient();
});

describe('generateDesignCodeTool', () => {
  it('默认 css 格式返回 HTML 和 CSS 两个代码块', async () => {
    const result = await callGenerateDesignCode(client);
    const blocks = textBlocks(result);

    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatch(/^```html\n/);
    expect(blocks[0]).toContain('<div class="lanhu-root">');
    expect(blocks[0]).toContain('<span class="lanhu-title"');
    expect(blocks[1]).toMatch(/^```css\n/);
    expect(blocks[1]).toContain('.lanhu-root {');
    expect(blocks[1]).toContain('background-color: #fff;');
    expect(getDesignImageInfoMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: { project_id: projectId, image_id: imageId } }),
    );
    expect(storeSchemaReviseMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: { version_id: versionId } }),
    );
    expect(fetchCodeMetadataMock).toHaveBeenCalledWith(schemaUrl);
  });

  it('inline 格式把样式写回 HTML，不返回 CSS 代码块', async () => {
    const result = await callGenerateDesignCode(client, { format: 'inline' });
    const blocks = textBlocks(result);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toContain('style="width: 100px; height: 50px; background-color: #fff"');
    expect(blocks[0]).not.toContain('```css');
    expect(blocks[0]).not.toContain('class=');
  });

  it('tailwind 格式返回工具类 HTML，不返回 CSS 代码块', async () => {
    const result = await callGenerateDesignCode(client, { format: 'tailwind' });
    const blocks = textBlocks(result);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toContain('bg-[#fff]');
    expect(blocks[0]).toContain('text-base');
    expect(blocks[0]).toContain('text-[#111]');
    expect(blocks[0]).not.toContain('lanhu-');
    expect(blocks[0]).not.toContain('```css');
  });

  it('textOutput=file 时把 HTML 和 CSS 保存为本地文件', async () => {
    const result = await callGenerateDesignCode(client, { textOutput: 'file' });
    const blocks = textBlocks(result);
    expect(blocks).toHaveLength(2);

    const paths = blocks.map((block) => {
      const match = /^插入一个文件: (.+)$/.exec(block);
      if (!match?.[1]) throw new Error(`缺少文件路径：${block}`);
      return match[1];
    });
    const [htmlPath, cssPath] = paths;
    if (!htmlPath || !cssPath) throw new Error('未返回 HTML/CSS 文件路径');

    expect(htmlPath).toMatch(/\.html$/);
    expect(cssPath).toMatch(/\.css$/);
    try {
      expect(await readFile(htmlPath, 'utf8')).toContain('<div class="lanhu-root">');
      expect(await readFile(cssPath, 'utf8')).toContain('.lanhu-root {');
    } finally {
      await Promise.all(paths.map((filePath) => rm(filePath, { force: true })));
    }
  });

  it('画板未开启设计图转代码或 schema 不可用时返回错误', async () => {
    storeSchemaReviseMock.mockRejectedValue(new ApiBusinessError('10001', '版本数据不存在'));

    const result = await callGenerateDesignCode(client);
    const blocks = textBlocks(result);

    expect(result.isError).toBe(true);
    expect(blocks[0]).toContain('版本数据不存在');
    expect(fetchCodeMetadataMock).not.toHaveBeenCalled();
  });

  it('schema 缺少 data_resource_url 时返回错误', async () => {
    storeSchemaReviseMock.mockResolvedValue({
      data: { code: '00000', msg: 'success', data: {} },
    });

    const result = await callGenerateDesignCode(client);
    const blocks = textBlocks(result);

    expect(result.isError).toBe(true);
    expect(blocks[0]).toContain('缺少 code 数据地址');
    expect(fetchCodeMetadataMock).not.toHaveBeenCalled();
  });
});
