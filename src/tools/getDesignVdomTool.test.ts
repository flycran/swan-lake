import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadDesignTree } from '../lanhu/design/load';
import type { SketchColor, SketchTextStyle } from '../lanhu/design/model';
import type { SketchLayerNode } from '../lanhu/design/tree';
import { createServer } from '../server';

vi.mock('../lanhu/design/load', () => ({ loadDesignTree: vi.fn() }));

const mockedLoad = vi.mocked(loadDesignTree);

const projectId = '00000000-0000-4000-8000-000000000001';
const imageId = '00000000-0000-4000-8000-000000000002';

const fill: SketchColor = { r: 255, g: 0, b: 0, a: 1, value: '#ff0000' };

const run = (props: Partial<SketchTextStyle> = {}): SketchTextStyle => ({
  font: 'Inter-Regular',
  size: 20,
  line: 40,
  color: fill,
  spacing: 0,
  spacingPercent: null,
  strikethrough: 0,
  transform: 0,
  style: 'normal',
  ...props,
});

const textNode = (styles: SketchTextStyle[]): SketchLayerNode => ({
  id: 'rich',
  parentID: null,
  type: 'text',
  left: 0,
  top: 0,
  width: 120,
  height: 40,
  level: 0,
  children: [],
  font: {
    content: '红蓝',
    styles,
    font: 'Inter-Regular',
    size: 20,
    line: 40,
    color: fill,
    spacing: 0,
    spacingPercent: null,
    transform: 0,
  },
});

async function connectClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function callGetDesignVdom(client: Client): Promise<any> {
  return client.callTool({
    name: 'getDesignVdom',
    arguments: { project_id: projectId, image_id: imageId, include_image: false },
  });
}

let client: Client;

beforeEach(async () => {
  vi.clearAllMocks();
  client = await connectClient();
});

describe('getDesignVdomTool', () => {
  it('vdom 输出带缩进换行，文本节点保持内联', async () => {
    const tree: SketchLayerNode = {
      id: 'root',
      parentID: null,
      type: 'frame',
      width: 200,
      height: 100,
      level: 0,
      children: [
        {
          id: 'child',
          parentID: 'root',
          type: 'shape',
          left: 10,
          top: 10,
          width: 50,
          height: 20,
          level: 1,
          children: [],
        },
        {
          ...textNode([run({ size: 20 })]),
          parentID: 'root',
          left: 0,
          top: 0,
          level: 1,
        },
      ],
    };
    mockedLoad.mockResolvedValue({ info: {}, version: {}, tree } as never);

    const result = await callGetDesignVdom(client);
    const text = result.content[0].text as string;

    expect(text).toContain('```html\n<view');
    expect(text).toMatch(
      /<view[^>]*>\n {2}<view[^>]*><\/view>\n {2}<view[^>]*><text[^>]*>红蓝<\/text><\/view>/,
    );
  });

  it('富文本分段无法还原整段文本时，输出末尾给出带 issue 入口的提示', async () => {
    mockedLoad.mockResolvedValue({
      info: {},
      version: {},
      tree: textNode([run({ size: 20 }), run({ size: 14 })]),
    } as never);

    const result = await callGetDesignVdom(client);
    expect(result.content[0].text).toContain('红蓝');
    const noticeText = result.content[result.content.length - 1].text as string;
    expect(noticeText).toContain('## 提示');
    expect(noticeText).toContain('富文本分段无法还原整段文本');
    expect(noticeText).toContain('创建 issue');
    expect(noticeText).toContain('https://github.com/flycran/swan-lake/issues/new');
  });
});
