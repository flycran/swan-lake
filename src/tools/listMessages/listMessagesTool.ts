import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import type { MessageItem, MessageLinkTarget, MessageObjs } from '../../api';
import { loadMessages } from '../../lanhu/message/message';
import { toolWrap } from '../../tool-result';
import { no_cache, project_id, team_id, text_offset } from '../../utils/schema';
import listMessagesDescription from './listMessages.md' with { type: 'text' };

const inputSchema = z.object({
  state: z
    .enum(['unread', 'all', 'history'])
    .default('unread')
    .describe('消息状态：unread（默认）只返回未读，all 返回全部，history 只返回已读'),
  source_type: z
    .enum(['project', 'team', 'ts', 'company'])
    .default('project')
    .describe('消息来源：project（默认）/ team / ts / company'),
  project_id: project_id.optional().describe('项目ID；source_type=project 时限定到该项目'),
  team_id: team_id.describe('团队ID，限定范围'),
  template_type: z
    .string()
    .min(1)
    .optional()
    .describe(
      '模板类别过滤（如 image / comment_image / product / comment_product / bookmark）；不传返回全部消息',
    ),
  about_me: z.boolean().optional().describe('是否只看与我相关的消息'),
  page: z.number().int().min(1).default(1).describe('页码，从 1 开始'),
  page_size: z.number().int().min(1).max(100).default(20).describe('每页条数，1~100，默认 20'),
  text_offset,
  no_cache,
});

export type listMessagesParams = z.output<typeof inputSchema>;

/** 消息接口用空字符串表示「不适用」，这里取第一个非空值。 */
function pick(...values: (string | undefined | null)[]): string | undefined {
  return values.find((value): value is string => typeof value === 'string' && value.length > 0);
}

/** 从消息的跳转信息里找出真正携带参数的目标；未使用的目标都是空占位对象。 */
function pickLinkTarget(objs: MessageObjs): MessageLinkTarget | undefined {
  const linkInfo = objs.link_info;
  return [
    linkInfo?.comment,
    linkInfo?.image,
    linkInfo?.sector,
    linkInfo?.target_image,
    linkInfo?.target_sector,
    linkInfo?.folder,
    linkInfo?.target_folder,
    linkInfo?.approve,
    objs.link_addr,
  ].find(
    (target) =>
      target &&
      (Boolean(target.target_id) || Object.values(target.params ?? {}).some((value) => value)),
  );
}

/** 把消息压缩成定位项目 / 画板 / 评论等资源所需的字段；消息未读与评论已读互不影响。 */
function toMessage(item: MessageItem) {
  const { project, team } = item.msg_objs;
  const params = pickLinkTarget(item.msg_objs)?.params;
  return {
    msg_id: item.msg_id,
    template: item.msg_template,
    time: new Date(item.create_time).toISOString(),
    read: item.is_read,
    project_id: pick(item.project_id, project?.curr?.id, team?.project?.id, params?.project_id),
    project_name: pick(item.project_name, project?.curr?.name, team?.project?.name),
    team_id: pick(team?.curr?.id, params?.team_id),
    team_name: pick(team?.curr?.name, item.tenant_name),
    image_id: pick(project?.image?.id, params?.image_id),
    image_name: pick(project?.image?.name),
    image_type: pick(params?.image_type),
    version_id: pick(params?.version_id),
    comment_id: pick(project?.comment?.id, params?.comment_id),
    comment: pick(project?.comment?.name),
    sector_id: pick(project?.sector?.id),
    sector_name: pick(project?.sector?.name),
    bookmark_id: pick(project?.bookmark?.id),
    bookmark_name: pick(project?.bookmark?.name),
    user: pick(
      item.username,
      item.msg_objs.user?.operator?.name,
      item.msg_objs.user?.grantee?.name,
    ),
  };
}

export function listMessagesTool(server: McpServer) {
  server.registerTool(
    'listMessages',
    {
      description: listMessagesDescription,
      inputSchema,
    },
    toolWrap(
      async ({
        state,
        source_type,
        project_id,
        team_id,
        template_type,
        about_me,
        page,
        page_size,
      }) => {
        const body = await loadMessages({
          state,
          source_type,
          project_id,
          team_id,
          template_type,
          about_me,
          page,
          page_size,
        });
        const { total, has_next, msgs } = body.result;
        return {
          total,
          has_next,
          messages: msgs.map(toMessage),
        };
      },
    ),
  );
}
