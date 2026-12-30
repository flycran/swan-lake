import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { markImageCommentRead } from '../../lanhu/comment/image';
import { toolWrap } from '../../tool-result';
import { project_id, team_id } from '../../utils/schema';
import markCommentReadDescription from './markCommentRead.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  comment_id: z
    .string()
    .min(1)
    .describe('画板根评论 id，来自 getDesignVdom 输出；回复无法标记已读'),
  team_id: team_id.describe('团队ID，可选'),
});

export type markCommentReadParams = z.output<typeof inputSchema>;

export function markCommentReadTool(server: McpServer) {
  server.registerTool(
    'markCommentRead',
    {
      description: markCommentReadDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, comment_id, team_id }) => {
      await markImageCommentRead({ project_id, comment_id, team_id });
      return { comment_id };
    }),
  );
}
