import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MessageItem } from '../../api';
import { listMessages } from '../../api/sdk.gen';
import { ApiBusinessError } from '../../lanhu/api/client-config';
import { createServer } from '../../server';

vi.mock('../../api/sdk.gen', () => ({ listMessages: vi.fn() }));

const mockedApi = vi.mocked({ listMessages });

const project_id = '11111111-1111-4111-8111-111111111111';
const image_id = '22222222-2222-4222-8222-222222222222';
const comment_id = '33333333-3333-4333-8333-333333333333';
const team_id = '44444444-4444-4444-8444-444444444444';
const version_id = '55555555-5555-4555-8555-555555555555';

/** 画板新增评论消息：跳转参数完整 */
function newCommentMessage(overrides: Partial<MessageItem> = {}): MessageItem {
  return {
    create_time: 1767000000000,
    is_read: false,
    msg_custom: {},
    msg_id: 'msg-new',
    msg_template: 'project_comment_new',
    msg_objs: {
      project: {
        curr: { id: project_id, name: 'swan-lake' },
        image: { id: image_id, name: '首页' },
        comment: { id: comment_id, name: '这个间距不对' },
      },
      link_info: {
        comment: {
          target_id: 'image',
          params: {
            project_id,
            team_id,
            image_id,
            version_id,
            comment_id,
          },
        },
      },
    },
    project_id,
    project_name: 'swan-lake',
    tenant_name: '团队',
    username: 'Flycran',
    ...overrides,
  };
}

/** 回复消息：link_info 参数为空，只能从 msg_objs.project 里取资源 id */
function replyMessage(): MessageItem {
  return {
    ...newCommentMessage(),
    msg_id: 'msg-reply',
    msg_template: 'project_comment_reply',
    msg_objs: {
      project: {
        curr: { id: project_id, name: 'swan-lake' },
        image: { id: image_id, name: '首页' },
        comment: { id: comment_id, name: '我来改' },
      },
      link_info: {
        comment: {
          params: {
            project_id: '',
            team_id: '',
            image_id: '',
            version_id: '',
            comment_id: '',
          },
        },
      },
    },
  };
}

/** 画板新增消息：资源 id 在 msg_objs.project，跳转参数在 link_info.image */
function imageNewMessage(): MessageItem {
  return {
    create_time: 1767000000000,
    is_read: true,
    msg_custom: {},
    msg_id: 'msg-image',
    msg_template: 'project_image_new',
    msg_objs: {
      project: {
        curr: { id: project_id, name: 'swan-lake' },
        image: { id: image_id, name: '首页' },
      },
      link_info: {
        image: {
          target_id: 'project',
          params: { project_id, team_id, image_id, image_type: 'image', version_id },
        },
      },
    },
    project_id,
    project_name: 'swan-lake',
    tenant_name: '团队',
    username: 'Flycran',
  };
}

/** 卡片新增消息：msg_objs.project 没有 image，跳转参数在 link_addr */
function cardNewMessage(): MessageItem {
  return {
    create_time: 1767000000000,
    is_read: true,
    msg_custom: {},
    msg_id: 'msg-card',
    msg_template: 'project_card_new',
    msg_objs: {
      project: {
        curr: { id: project_id, name: 'swan-lake' },
      },
      link_addr: {
        target_id: 'project',
        params: { project_id, team_id, image_id, image_type: 'card', version_id },
      },
    },
    project_id,
    project_name: 'swan-lake',
    tenant_name: '团队',
    username: 'Flycran',
  };
}

/** 分组删除消息：资源在 msg_objs.project.sector */
function sectorDelMessage(): MessageItem {
  return {
    create_time: 1767000000000,
    is_read: true,
    msg_custom: {},
    msg_id: 'msg-sector',
    msg_template: 'project_sector_del',
    msg_objs: {
      project: {
        curr: { id: project_id, name: 'swan-lake' },
        sector: { id: 'sector-1', name: 'Typography' },
      },
    },
    project_id,
    project_name: 'swan-lake',
    tenant_name: '团队',
    username: 'Flycran',
  };
}

/** 团队项目删除消息：没有 msg_objs.project，团队在 msg_objs.team.curr */
function teamProjectDeleteMessage(): MessageItem {
  return {
    create_time: 1767000000000,
    is_read: true,
    msg_custom: {},
    msg_id: 'msg-team-project',
    msg_template: 'team_project_delete',
    msg_objs: {
      team: {
        curr: { id: team_id, name: '团队' },
        project: { id: project_id, name: 'swan-lake' },
      },
    },
    project_id,
    project_name: 'swan-lake',
    tenant_name: '',
    username: 'Flycran',
  };
}

function mockPage(msgs: MessageItem[], total = msgs.length, has_next = false): void {
  mockedApi.listMessages.mockResolvedValue({
    data: { code: '00000', msg: 'success', result: { total, has_next, msgs } },
  } as never);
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
  mockPage([newCommentMessage()]);
  client = await connectClient();
});

function callTool(args: Record<string, unknown> = {}): Promise<any> {
  return client.callTool({ name: 'listMessages', arguments: args });
}

function payloadOf(result: any): any {
  expect(result.isError).toBeUndefined();
  return JSON.parse(result.content[0].text);
}

describe('listMessagesTool', () => {
  it('默认取未读的项目消息（不限定模板类别），返回压缩后的消息字段', async () => {
    const payload = payloadOf(await callTool());

    expect(mockedApi.listMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        query: {
          state: 'unread',
          source_type: 'project',
          page: 1,
          page_size: 20,
        },
      }),
    );
    expect(payload).toEqual({
      total: 1,
      has_next: false,
      messages: [
        {
          msg_id: 'msg-new',
          template: 'project_comment_new',
          time: new Date(1767000000000).toISOString(),
          read: false,
          project_id,
          project_name: 'swan-lake',
          team_id,
          team_name: '团队',
          image_id,
          image_name: '首页',
          image_type: undefined,
          version_id,
          comment_id,
          comment: '这个间距不对',
          sector_id: undefined,
          sector_name: undefined,
          bookmark_id: undefined,
          bookmark_name: undefined,
          user: 'Flycran',
        },
      ],
    });
  });

  it('回复消息跳转参数为空时，从 msg_objs.project 取项目、画板和评论 id', async () => {
    mockPage([replyMessage()]);

    const payload = payloadOf(await callTool());

    expect(payload.messages[0]).toEqual({
      msg_id: 'msg-reply',
      template: 'project_comment_reply',
      time: new Date(1767000000000).toISOString(),
      read: false,
      project_id,
      project_name: 'swan-lake',
      team_id: undefined,
      team_name: '团队',
      image_id,
      image_name: '首页',
      image_type: undefined,
      version_id: undefined,
      comment_id,
      comment: '我来改',
      sector_id: undefined,
      sector_name: undefined,
      bookmark_id: undefined,
      bookmark_name: undefined,
      user: 'Flycran',
    });
  });

  it('画板、卡片、分组和团队项目消息都能提取对应资源', async () => {
    mockPage([imageNewMessage(), cardNewMessage(), sectorDelMessage(), teamProjectDeleteMessage()]);

    const payload = payloadOf(await callTool());

    expect(payload.messages[0]).toMatchObject({
      template: 'project_image_new',
      project_id,
      team_id,
      image_id,
      image_name: '首页',
      image_type: 'image',
      version_id,
    });
    expect(payload.messages[1]).toMatchObject({
      template: 'project_card_new',
      project_id,
      team_id,
      image_id,
      image_type: 'card',
      version_id,
    });
    expect(payload.messages[2]).toMatchObject({
      template: 'project_sector_del',
      project_id,
      sector_id: 'sector-1',
      sector_name: 'Typography',
    });
    expect(payload.messages[3]).toMatchObject({
      template: 'team_project_delete',
      project_id,
      project_name: 'swan-lake',
      team_id,
      team_name: '团队',
    });
  });

  it('透传状态、范围、模板、分页与过滤参数', async () => {
    const payload = payloadOf(
      await callTool({
        state: 'all',
        source_type: 'team',
        project_id,
        team_id,
        template_type: 'comment_image',
        about_me: true,
        page: 2,
        page_size: 50,
      }),
    );

    expect(mockedApi.listMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        query: {
          state: 'all',
          source_type: 'team',
          project_id,
          tenant_id: team_id,
          template_type: 'comment_image',
          about_me: 'true',
          page: 2,
          page_size: 50,
        },
      }),
    );
    expect(payload.total).toBe(1);
  });

  it('接口失败时返回错误信息', async () => {
    mockedApi.listMessages.mockRejectedValue(new ApiBusinessError('19991', '参数校验错误'));

    const result = await callTool();

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('参数校验错误');
  });
});
