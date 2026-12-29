import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { updateImageComment } from '../../api';
import {
  findImageComment,
  invalidateImageCommentCache,
  loadFreshImageComments,
} from '../../lanhu/comment/image';
import { buildImageCommentText } from '../../lanhu/comment/text';
import { getCurrentUserId } from '../../lanhu/comment/user';
import { ToolError, toolWrap } from '../../tool-result';
import { unwrap } from '../../utils/request-result-helpers';
import { image_id_required, no_cache, project_id } from '../../utils/schema';
import updateImageCommentDescription from './updateImageComment.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  image_id: image_id_required,
  comment_id: z.string().min(1).describe('要编辑的评论或回复 id（来自 getDesignVdom 输出）'),
  content: z
    .string()
    .min(1)
    .describe('新的正文；@ 提及写成 @[昵称](用户 id)（用户 id 是 UUID）；普通 @昵称 不会变成提及'),
  no_cache,
});

export type updateImageCommentParams = z.output<typeof inputSchema>;

export function updateImageCommentTool(server: McpServer) {
  server.registerTool(
    'updateImageComment',
    {
      title: 'updateImageComment',
      description: updateImageCommentDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, image_id, comment_id, content }) => {
      const comments = await loadFreshImageComments(image_id);
      const found = findImageComment(comments, comment_id);
      if (!found) throw new ToolError(`评论不存在：${comment_id}`);
      if (found.comment.user.id !== (await getCurrentUserId())) {
        throw new ToolError('只能修改自己创建的评论');
      }

      const text = buildImageCommentText(content);
      const body: Parameters<typeof updateImageComment>[0]['body'] = {
        project_id,
        comment_id,
        content: text.content,
        content_rich_text: text.contentRichText,
        users_id: text.userIds,
        update_time: 1,
      };
      if (!found.parent) {
        // 编辑根评论时前端会带上原位置/尺寸字段
        body.position_x = found.comment.position_x;
        body.position_y = found.comment.position_y;
        body.scale_x = found.comment.scale_x ?? 0;
        body.scale_y = found.comment.scale_y ?? 0;
        body.width = found.comment.width ?? 0;
        body.height = found.comment.height ?? 0;
        body.page_id = found.comment.page_id ?? '';
      }

      unwrap(await updateImageComment({ body }));
      invalidateImageCommentCache();
      return { comment_id };
    }),
  );
}
