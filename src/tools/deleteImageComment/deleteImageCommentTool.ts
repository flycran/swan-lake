import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { deleteImageComment } from '../../api';
import {
  findImageComment,
  invalidateImageCommentCache,
  loadFreshImageComments,
} from '../../lanhu/comment/image';
import { getCurrentUserId } from '../../lanhu/comment/user';
import { ToolError, toolWrap } from '../../tool-result';
import { unwrap } from '../../utils/request-result-helpers';
import { image_id_required, no_cache, project_id } from '../../utils/schema';
import deleteImageCommentDescription from './deleteImageComment.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  image_id: image_id_required,
  comment_id: z.string().min(1).describe('要删除的评论或回复 id（来自 getDesignVdom 输出）'),
  no_cache,
});

export type deleteImageCommentParams = z.output<typeof inputSchema>;

export function deleteImageCommentTool(server: McpServer) {
  server.registerTool(
    'deleteImageComment',
    {
      title: 'deleteImageComment',
      description: deleteImageCommentDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, image_id, comment_id }) => {
      const comments = await loadFreshImageComments(image_id);
      const found = findImageComment(comments, comment_id);
      if (!found) throw new ToolError(`评论不存在：${comment_id}`);
      if (found.comment.user.id !== (await getCurrentUserId())) {
        throw new ToolError('只能删除自己创建的评论');
      }

      unwrap(
        await deleteImageComment({
          query: { comment_id, image_id, project_id, update_time: 1 },
        }),
      );
      invalidateImageCommentCache();
      return { deleted: true, comment_id };
    }),
  );
}
