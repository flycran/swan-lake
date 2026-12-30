import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { loadUnreadMessageCount } from '../../lanhu/message/message';
import { toolWrap } from '../../tool-result';
import { no_cache, project_id, team_id } from '../../utils/schema';
import getUnreadMessageCountDescription from './getUnreadMessageCount.md' with { type: 'text' };

const inputSchema = z.object({
  source_type: z
    .enum(['all', 'team', 'project', 'ts', 'company'])
    .default('all')
    .describe('统计范围：all（默认）/ team / project / ts / company'),
  team_id: team_id.describe('团队ID，限定统计范围'),
  project_id: project_id
    .optional()
    .describe('项目ID，限定统计范围；source_type=project 时限定到该项目'),
  template_type: z
    .string()
    .min(1)
    .optional()
    .describe(
      '模板类别过滤（如 image / comment_image / product / comment_product / bookmark）；不传统计全部消息',
    ),
  no_cache,
});

export type getUnreadMessageCountParams = z.output<typeof inputSchema>;

export function getUnreadMessageCountTool(server: McpServer) {
  server.registerTool(
    'getUnreadMessageCount',
    {
      description: getUnreadMessageCountDescription,
      inputSchema,
    },
    toolWrap(async ({ source_type, team_id, project_id, template_type }) => {
      const count = await loadUnreadMessageCount({
        source_type,
        team_id,
        project_id,
        template_type,
      });
      return { count };
    }),
  );
}
