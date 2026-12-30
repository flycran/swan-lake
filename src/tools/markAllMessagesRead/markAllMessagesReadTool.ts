import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { markAllMessagesRead } from '../../lanhu/message/message';
import { toolWrap } from '../../tool-result';
import { project_id, team_id } from '../../utils/schema';
import markAllMessagesReadDescription from './markAllMessagesRead.md' with { type: 'text' };

const inputSchema = z.object({
  source_type: z
    .enum(['all', 'team', 'project', 'ts', 'company'])
    .default('all')
    .describe('标记范围：all（默认）/ team / project / ts / company'),
  team_id: team_id.describe('团队ID，限定范围'),
  project_id: project_id
    .optional()
    .describe('项目ID，限定范围；source_type=project 时只标该项目的消息'),
  template_type: z
    .string()
    .min(1)
    .optional()
    .describe(
      '模板类别过滤（如 image / comment_image / product / comment_product / bookmark）；不传标记全部消息',
    ),
});

export type markAllMessagesReadParams = z.output<typeof inputSchema>;

export function markAllMessagesReadTool(server: McpServer) {
  server.registerTool(
    'markAllMessagesRead',
    {
      description: markAllMessagesReadDescription,
      inputSchema,
    },
    toolWrap(async ({ source_type, team_id, project_id, template_type }) => {
      await markAllMessagesRead({ source_type, team_id, project_id, template_type });
      return { ok: true };
    }),
  );
}
