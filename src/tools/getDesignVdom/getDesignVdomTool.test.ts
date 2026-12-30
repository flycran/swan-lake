import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DesignComment } from '../../api';
import { getUserDetail, listImageComments } from '../../api/sdk.gen';
import { downloadDesignImage } from '../../lanhu/asset/download';
import { loadDesignTree } from '../../lanhu/design/load';
import type { SketchColor, SketchTextStyle } from '../../lanhu/design/model';
import type { SketchLayerNode } from '../../lanhu/design/tree';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({ getUserDetail: vi.fn(), listImageComments: vi.fn() }));
vi.mock('../../lanhu/design/load', () => ({ loadDesignTree: vi.fn() }));
vi.mock('../../lanhu/asset/download', () => ({ downloadDesignImage: vi.fn() }));

const mockedLoad = vi.mocked(loadDesignTree);
const mockedDownload = vi.mocked(downloadDesignImage);
const mockedListComments = vi.mocked(listImageComments);
const mockedGetUserDetail = vi.mocked(getUserDetail);

function mockComments(comments: DesignComment[]): void {
  mockedListComments.mockResolvedValue({
    data: {
      has_comment: comments.length > 0,
      has_next: false,
      total: comments.length,
      result: comments,
    },
  } as never);
}

const projectId = '00000000-0000-4000-8000-000000000001';
const imageId = '00000000-0000-4000-8000-000000000002';
const boardUrl = 'https://example.test/board.png';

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

const designComment = (props: Partial<DesignComment> & { id: string }): DesignComment => ({
  content: '间距不对',
  create_time: 1797441741,
  update_time: 1797441741,
  position_x: 0.6188852015316502,
  position_y: 0.6526312399980496,
  read: false,
  replies: [],
  user: { id: 'user', name: '张三.星宿', nickname: '张三', avatar: '', color: 'purple' },
  version: { version_id: 'version', version_info: '版本1' },
  ...props,
});

function jsonBlock(result: { content?: Array<{ type: string; text?: string }> }): string {
  const block = result.content?.find(
    (item: { type: string; text?: string }) =>
      item.type === 'text' && item.text?.startsWith('```json'),
  );
  const text = block?.text;
  if (!text) throw new TypeError('工具结果缺少 JSON 评论块');
  return text.slice('```json\n'.length, -'\n```'.length);
}

async function connectClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function callGetDesignVdom(client: Client, args: Record<string, unknown> = {}): Promise<any> {
  return client.callTool({
    name: 'getDesignVdom',
    arguments: { project_id: projectId, image_id: imageId, include_image: false, ...args },
  });
}

let client: Client;

beforeEach(async () => {
  vi.clearAllMocks();
  mockComments([]);
  mockedGetUserDetail.mockResolvedValue({
    data: { code: '00000', msg: 'success', result: { id: 'user', name: '张三', nickname: '张三' } },
  } as never);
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
    mockedLoad.mockResolvedValue({ info: { width: 100, height: 50 }, version: {}, tree } as never);

    const result = await callGetDesignVdom(client);
    const text = result.content[0].text as string;

    expect(text).toContain('```html\n<view');
    expect(text).toMatch(
      /<view[^>]*>\n {2}<view[^>]*><\/view>\n {2}<view[^>]*><text[^>]*>红蓝<\/text><\/view>/,
    );
  });

  it('include_name / include_style 可关闭对应 VDOM 输出', async () => {
    const tree: SketchLayerNode = {
      id: 'root',
      name: '画板',
      parentID: null,
      type: 'frame',
      width: 100,
      height: 50,
      level: 0,
      children: [
        {
          id: 'child',
          name: '按钮',
          parentID: 'root',
          type: 'shape',
          left: 10,
          top: 10,
          width: 20,
          height: 10,
          level: 1,
          children: [],
          fills: [{ type: 'color', color: fill, _varColorName: 'color/base' }],
        },
      ],
    };
    mockedLoad.mockResolvedValue({ info: { width: 100, height: 50 }, version: {}, tree } as never);

    const withoutName = await callGetDesignVdom(client, { include_name: false });
    expect(withoutName.content[0].text).not.toContain('name=');
    expect(withoutName.content[0].text).toContain('width: 20px');

    const withoutStyle = await callGetDesignVdom(client, { include_style: false });
    expect(withoutStyle.content[0].text).toContain('name="按钮"');
    expect(withoutStyle.content[0].text).not.toContain('style=');
    expect(withoutStyle.content[0].text).toContain('position-x="10"');
  });

  it('富文本分段无法还原整段文本时，输出末尾给出带 issue 入口的提示', async () => {
    mockedLoad.mockResolvedValue({
      info: { width: 100, height: 50 },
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

  it('include_image 使用 1x 底图，便于目测坐标直接当画板坐标', async () => {
    const tree: SketchLayerNode = {
      id: 'root',
      parentID: null,
      type: 'frame',
      width: 200,
      height: 100,
      level: 0,
      children: [],
    };
    mockedLoad.mockResolvedValue({
      info: { width: 100, height: 50 },
      version: { url: boardUrl },
      tree,
    } as never);
    mockedDownload.mockResolvedValue({
      data: new Uint8Array([1, 2, 3]).buffer,
      format: 'png',
      mimeType: 'image/png',
      url: boardUrl,
    });

    const result = await callGetDesignVdom(client, { include_image: true });

    expect(mockedDownload).toHaveBeenCalledWith(boardUrl, { designWidth: 200 }, 1);
    expect(result.content.some((block: { type: string }) => block.type === 'image')).toBe(true);
  });

  it('默认返回未读评论，x/y 换算为卡片逻辑尺寸，lid 按设计坐标命中最近节点', async () => {
    const tree: SketchLayerNode = {
      id: 'root',
      parentID: null,
      type: 'frame',
      width: 200,
      height: 100,
      level: 0,
      children: [
        {
          id: 'comment-target',
          parentID: 'root',
          type: 'shape',
          left: 120,
          top: 60,
          width: 50,
          height: 20,
          level: 1,
          children: [],
        },
      ],
    };
    mockedLoad.mockResolvedValue({
      info: { width: 100, height: 50 },
      version: { id: 'version' },
      tree,
    } as never);
    mockComments([
      designComment({
        id: 'unread',
        replies: [designComment({ id: 'reply', content: '回复' })],
      }),
      designComment({ id: 'read', content: '已读', read: true }),
    ]);

    const result = await callGetDesignVdom(client);
    const comments = JSON.parse(jsonBlock(result));

    expect(comments).toHaveLength(1);
    expect(comments[0]).toEqual({
      id: 'unread',
      name: '张三',
      content: '间距不对',
      date: '2026-12-16T17:22:21.000Z',
      from_self: true,
      x: 61,
      y: 32,
      lid: 'comment-target',
      replies: [
        {
          id: 'reply',
          name: '张三',
          content: '回复',
          date: '2026-12-16T17:22:21.000Z',
          from_self: true,
        },
      ],
    });
  });

  it('unread/read/all 按已读状态筛选评论，all 额外输出 read', async () => {
    const comments = [
      designComment({
        id: 'unread',
        replies: [designComment({ id: 'reply', content: '回复', read: true })],
      }),
      designComment({ id: 'read', content: '已读', read: true }),
    ];
    mockedLoad.mockResolvedValue({
      info: { width: 100, height: 50 },
      version: { id: 'version' },
      tree: textNode([]),
    } as never);
    mockComments(comments);

    const readResult = await callGetDesignVdom(client, { comments: 'read' });
    expect(JSON.parse(jsonBlock(readResult))).toEqual([
      expect.objectContaining({ id: 'read', content: '已读' }),
    ]);

    const unreadResult = await callGetDesignVdom(client, { comments: 'unread' });
    expect(JSON.parse(jsonBlock(unreadResult))).toEqual([
      expect.objectContaining({ id: 'unread' }),
    ]);

    const allResult = await callGetDesignVdom(client, { comments: 'all' });
    expect(JSON.parse(jsonBlock(allResult))).toEqual([
      expect.objectContaining({
        id: 'unread',
        read: false,
        replies: [
          {
            id: 'reply',
            name: '张三',
            content: '回复',
            date: '2026-12-16T17:22:21.000Z',
            from_self: true,
            read: true,
          },
        ],
      }),
      expect.objectContaining({ id: 'read', read: true }),
    ]);
  });

  it('评论正文归一化提及，富文本为 <br> 时回退纯文本', async () => {
    mockedLoad.mockResolvedValue({
      info: { width: 100, height: 50 },
      version: { id: 'version' },
      tree: textNode([]),
    } as never);
    mockComments([
      designComment({
        id: 'mention',
        content: ' @Flycran 提及回复',
        content_rich_text:
          '&nbsp;<span contenteditable="false" lh-user-id="3f2504e0-4f89-41d3-9a0c-0305e82c3301">@Flycran</span>&nbsp;提及回复',
        replies: [
          designComment({
            id: 'placeholder',
            content: '画板内评论',
            content_rich_text: '<br>',
          }),
        ],
      }),
    ]);

    const comments = JSON.parse(jsonBlock(await callGetDesignVdom(client)));

    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({
      id: 'mention',
      content: '@[Flycran](3f2504e0-4f89-41d3-9a0c-0305e82c3301) 提及回复',
      replies: [{ id: 'placeholder', content: '画板内评论' }],
    });
    expect(mockedListComments).toHaveBeenCalledWith(
      expect.objectContaining({
        query: { image_id: imageId, all: 'true', page: 1, pageSize: 10000 },
      }),
    );
  });

  it('只保留当前版本的评论（接口 vid 不生效，本地按 version.version_id 过滤）', async () => {
    mockedLoad.mockResolvedValue({
      info: { width: 100, height: 50 },
      version: { id: 'version' },
      tree: textNode([]),
    } as never);
    mockComments([
      designComment({ id: 'current', version: { version_id: 'version', version_info: '版本1' } }),
      designComment({ id: 'old', version: { version_id: 'other', version_info: '旧版本' } }),
    ]);

    const comments = JSON.parse(jsonBlock(await callGetDesignVdom(client)));

    expect(comments.map((c: { id: string }) => c.id)).toEqual(['current']);
  });

  it('评论读取失败时降级：vdom 照常返回，评论块为空并给出提示', async () => {
    mockedLoad.mockResolvedValue({
      info: { width: 100, height: 50 },
      version: { id: 'version' },
      tree: textNode([]),
    } as never);
    mockedListComments.mockRejectedValue(new Error('comments failed'));

    const result = await callGetDesignVdom(client);
    const text = result.content
      .filter((block: { type: string }) => block.type === 'text')
      .map((block: { text: string }) => block.text)
      .join('\n');

    expect(text).toContain('```html');
    expect(jsonBlock(result)).toBe('[]');
    expect(text).toContain('读取画板评论失败');
    expect(text).toContain('comments failed');
  });

  it('当前用户查询失败时直接报错，不输出 from_self: false', async () => {
    mockedLoad.mockResolvedValue({
      info: { width: 100, height: 50 },
      version: { id: 'version' },
      tree: textNode([]),
    } as never);
    mockComments([designComment({ id: 'unread' })]);
    mockedGetUserDetail.mockRejectedValue(new Error('user failed'));

    const result = await callGetDesignVdom(client);

    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('user failed');
  });

  it('comments=none 不输出评论块', async () => {
    mockedLoad.mockResolvedValue({
      info: { width: 100, height: 50 },
      version: { id: 'version' },
      tree: textNode([]),
    } as never);
    mockComments([designComment({ id: 'unread' })]);

    const result = await callGetDesignVdom(client, { comments: 'none' });
    const text = result.content
      .filter((block: { type: string }) => block.type === 'text')
      .map((block: { text: string }) => block.text)
      .join('\n');

    expect(text).toContain('```html');
    expect(text).not.toContain('```json');
  });

  it('画板支持设计图转代码时追加 generateDesignCode 提示', async () => {
    mockedLoad.mockResolvedValue({
      info: { dds_jump_status: 1 },
      version: {},
      tree: textNode([]),
    } as never);

    const result = await callGetDesignVdom(client, { comments: 'none' });
    const noticeText = result.content[result.content.length - 1].text as string;

    expect(noticeText).toContain('## 提示');
    expect(noticeText).toContain('generateDesignCode');
  });

  it('画板未开启设计图转代码时不追加提示', async () => {
    mockedLoad.mockResolvedValue({
      info: { dds_jump_status: 4 },
      version: {},
      tree: textNode([]),
    } as never);

    const result = await callGetDesignVdom(client, { comments: 'none' });

    expect(
      result.content.some((block: { text?: string }) => block.text?.includes('generateDesignCode')),
    ).toBe(false);
  });
});
