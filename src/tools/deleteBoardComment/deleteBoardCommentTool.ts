import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { deleteComment } from '../../api';
import {
  findBoardComment,
  invalidateBoardCommentCache,
  loadFreshProjectComments,
} from '../../lanhu/comment/board';
import { getCurrentUserId } from '../../lanhu/comment/user';
import { ToolError, toolWrap } from '../../tool-result';
import { unwrap } from '../../utils/request-result-helpers';
import { no_cache, project_id } from '../../utils/schema';
import deleteBoardCommentDescription from './deleteBoardComment.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  comment_id: z.string().min(1).describe('要删除的评论或回复 id（来自 getProjectBoardMap 输出）'),
  no_cache,
});

export type deleteBoardCommentParams = z.output<typeof inputSchema>;

export function deleteBoardCommentTool(server: McpServer) {
  server.registerTool(
    'deleteBoardComment',
    {
      title: 'deleteBoardComment',
      description: deleteBoardCommentDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, comment_id }) => {
      const source = await loadFreshProjectComments(project_id);
      const found = findBoardComment(source, comment_id);
      if (!found) throw new ToolError(`评论不存在：${comment_id}`);
      if (found.comment.create_by !== (await getCurrentUserId())) {
        throw new ToolError('只能删除自己创建的评论');
      }

      unwrap(
        await deleteComment({
          body: {
            comment_id,
            resource_id: found.anchor.resource_id,
            resource_type: found.anchor.resource_type,
          },
        }),
      );
      invalidateBoardCommentCache();
      return { deleted: true, comment_id };
    }),
  );
}
