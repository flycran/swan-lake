import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { listProjectImages } from '../../api';
import {
  findImageComment,
  invalidateImageCommentCache,
  loadFreshImageComments,
  postImageComment,
} from '../../lanhu/comment/image';
import { buildImageCommentText } from '../../lanhu/comment/text';
import { ToolError, toolWrap } from '../../tool-result';
import { unwrap } from '../../utils/request-result-helpers';
import { image_id_required, no_cache, project_id } from '../../utils/schema';
import createImageCommentDescription from './createImageComment.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  image_id: image_id_required,
  content: z
    .string()
    .min(1)
    .describe(
      '评论正文；@ 提及写成 @[昵称](用户 id)，如 @[Flycran](9b36...)，工具会生成画板评论的 mention span 和 users_id；普通 @昵称 不会变成提及',
    ),
  reply_to: z
    .string()
    .min(1)
    .optional()
    .describe('回复根评论：传根评论的 comment_id（来自 getDesignVdom 输出）；传了不需要 x / y'),
  x: z
    .number()
    .optional()
    .describe('新建根评论时的画板内坐标 x（px，与 getDesignVdom 评论的 x 同坐标系）'),
  y: z
    .number()
    .optional()
    .describe('新建根评论时的画板内坐标 y（px，与 getDesignVdom 评论的 y 同坐标系）'),
  no_cache,
});

export type createImageCommentParams = z.output<typeof inputSchema>;

export function createImageCommentTool(server: McpServer) {
  server.registerTool(
    'createImageComment',
    {
      title: 'createImageComment',
      description: createImageCommentDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, image_id, content, reply_to, x, y }) => {
      const imagesRes = await listProjectImages({ query: { project_id } });
      const project = unwrap(imagesRes).data;
      const image = project.images.find((item) => item.id === image_id);
      if (!image) throw new ToolError(`画板不存在：${image_id}`);
      if (!image.latest_version) {
        throw new ToolError(`画板 ${image_id} 缺少版本信息`);
      }

      const text = buildImageCommentText(content);
      const comment_id = randomUUID();

      if (reply_to) {
        if (x !== undefined || y !== undefined) {
          throw new ToolError('回复评论不需要 x / y');
        }
        const comments = await loadFreshImageComments(image_id);
        const found = findImageComment(comments, reply_to);
        if (!found) throw new ToolError(`评论不存在：${reply_to}`);
        if (found.parent) {
          throw new ToolError('蓝湖界面不支持回复的回复，请回复根评论');
        }
        const result = await postImageComment({
          comment_id,
          image_id,
          project_id,
          reply_id: reply_to,
          p_name: project.name,
          content: text.content,
          content_rich_text: text.contentRichText,
          users_id: text.userIds,
          version_id: image.latest_version,
          update_time: 1,
        });
        if (!findImageComment(result, comment_id)) {
          throw new ToolError('创建回复后接口未返回新回复');
        }
        invalidateImageCommentCache();
        return { comment_id };
      }

      if (x === undefined || y === undefined) {
        throw new ToolError('新建评论需要 x、y（画板内坐标 px）；回复评论传 reply_to');
      }
      if (image.width <= 0 || image.height <= 0) {
        throw new ToolError(`画板 ${image_id} 尺寸无效`);
      }
      if (x < 0 || x > image.width || y < 0 || y > image.height) {
        throw new ToolError(`坐标 (${x}, ${y}) 不在画板 ${image_id} 的范围内`);
      }

      const result = await postImageComment({
        comment_id,
        image_id,
        project_id,
        p_name: project.name,
        version_id: image.latest_version,
        content: text.content,
        content_rich_text: text.contentRichText,
        users_id: text.userIds,
        position_x: x / image.width,
        position_y: y / image.height,
        scale_x: 0,
        scale_y: 0,
        width: 0,
        height: 0,
      });
      if (!findImageComment(result, comment_id)) {
        throw new ToolError('创建评论后接口未返回新评论');
      }
      invalidateImageCommentCache();
      return { comment_id };
    }),
  );
}
