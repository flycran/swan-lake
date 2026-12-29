import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { updateComment } from '../../api';
import {
  findBoardComment,
  invalidateBoardCommentCache,
  loadFreshProjectComments,
} from '../../lanhu/comment/board';
import { buildBoardCommentText } from '../../lanhu/comment/text';
import { getCurrentUserId } from '../../lanhu/comment/user';
import { ToolError, toolWrap } from '../../tool-result';
import { unwrap } from '../../utils/request-result-helpers';
import { no_cache, project_id } from '../../utils/schema';
import updateBoardCommentDescription from './updateBoardComment.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  comment_id: z.string().min(1).describe('要编辑的评论或回复 id（来自 getProjectBoardMap 输出）'),
  content: z
    .string()
    .min(1)
    .describe('新的正文；@ 提及写成 @[昵称](用户 id)（用户 id 是 UUID）；普通 @昵称 不会变成提及'),
  no_cache,
});

export type updateBoardCommentParams = z.output<typeof inputSchema>;

export function updateBoardCommentTool(server: McpServer) {
  server.registerTool(
    'updateBoardComment',
    {
      title: 'updateBoardComment',
      description: updateBoardCommentDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, comment_id, content }) => {
      const text = buildBoardCommentText(content);
      const source = await loadFreshProjectComments(project_id);
      const found = findBoardComment(source, comment_id);
      if (!found) throw new ToolError(`评论不存在：${comment_id}`);
      if (found.comment.create_by !== (await getCurrentUserId())) {
        throw new ToolError('只能修改自己创建的评论');
      }

      const updated = unwrap(
        await updateComment({
          body: {
            comment_id,
            comment_text: text.commentText,
            at_list: text.atList,
            resource_id: found.anchor.resource_id,
            resource_type: found.anchor.resource_type,
          },
        }),
      ).result;

      invalidateBoardCommentCache();
      return { comment_id: updated.comment_id, update_time: updated.update_time };
    }),
  );
}
