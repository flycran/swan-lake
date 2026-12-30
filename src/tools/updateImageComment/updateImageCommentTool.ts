import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import type { DesignComment } from '../../api';
import { updateImageComment } from '../../api';
import {
  findImageComment,
  invalidateImageCommentCache,
  loadFreshImageComments,
} from '../../lanhu/comment/image';
import { buildImageCommentText } from '../../lanhu/comment/text';
import { getCurrentUserId } from '../../lanhu/comment/user';
import { ToolError, toolWrap } from '../../tool-result';
import { image_id_required, no_cache, project_id } from '../../utils/schema';
import updateImageCommentDescription from './updateImageComment.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  image_id: image_id_required,
  comment_id: z.string().min(1).describe('要编辑的评论或回复 id（来自 getDesignVdom 输出）'),
  content: z
    .string()
    .min(1)
    .describe(
      '新的正文；@ 提及写成 @[昵称](用户 id)（用户 id 是 UUID，用 searchTeamUsers 查；昵称优先用团队昵称 nickname，为空时用用户昵称 username）；普通 @昵称 不会变成提及',
    ),
  no_cache,
});

export type updateImageCommentParams = z.output<typeof inputSchema>;

/** 编辑根评论时原样回传的位置/尺寸字段；scale_x/scale_y/width/height/page_id 语义未验证，不做解读。 */
function rootCommentFields(comment: DesignComment) {
  const { position_x, position_y, scale_x, scale_y, width, height, page_id } = comment;
  return { position_x, position_y, scale_x, scale_y, width, height, page_id };
}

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
        ...(found.parent ? {} : rootCommentFields(found.comment)),
      };

      await updateImageComment({ body, throwOnError: true });
      invalidateImageCommentCache();
      return { comment_id };
    }),
  );
}
