import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { createComment, updateCommentAnchor } from '../../api';
import {
  getUserDetailOptions,
  listProjectImagesOptions,
  listProjectUsernamesOptions,
} from '../../api/@tanstack/react-query.gen';
import { read } from '../../lanhu/api/query-client';
import {
  findBoardComment,
  invalidateBoardCommentCache,
  loadFreshProjectComments,
} from '../../lanhu/comment/board';
import { buildBoardCommentText } from '../../lanhu/comment/text';
import { ToolError, ToolResult, toolWrap } from '../../tool-result';
import { image_id_required, no_cache, project_id } from '../../utils/schema';
import createBoardCommentDescription from './createBoardComment.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  content: z
    .string()
    .min(1)
    .describe(
      '评论正文；@ 提及写成 @[昵称](用户 id)，用户 id 是 UUID（用 searchTeamUsers 查），昵称优先用团队昵称 nickname、为空时用用户昵称 username，如 @[Flycran](3f2504e0-4f89-41d3-9a0c-0305e82c3301)；工具会生成总看板评论的 mention span 和 at_list；普通 @昵称 不会变成提及',
    ),
  reply_to: z
    .string()
    .min(1)
    .optional()
    .describe('回复根评论：传根评论的 comment_id；传了就不再新建锚点，也不需要 image_id / x / y'),
  image_id: image_id_required.optional().describe('新建评论时挂载的画板 id'),
  x: z
    .number()
    .optional()
    .describe('新建评论时的总看板坐标 x（与 getProjectBoardMap 输出里的 x 同坐标系）'),
  y: z
    .number()
    .optional()
    .describe('新建评论时的总看板坐标 y（与 getProjectBoardMap 输出里的 y 同坐标系）'),
  no_cache,
});

export type createBoardCommentParams = z.output<typeof inputSchema>;

export function createBoardCommentTool(server: McpServer) {
  server.registerTool(
    'createBoardComment',
    {
      title: 'createBoardComment',
      description: createBoardCommentDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, content, reply_to, image_id, x, y }) => {
      const text = buildBoardCommentText(content);

      if (reply_to) {
        if (image_id || x !== undefined || y !== undefined) {
          throw new ToolError('reply_to 不能和 image_id / x / y 同时传');
        }
        const source = await loadFreshProjectComments(project_id);
        const found = findBoardComment(source, reply_to);
        if (!found) throw new ToolError(`评论不存在：${reply_to}`);
        if (found.comment.type !== 1) {
          throw new ToolError('蓝湖界面不支持回复的回复，请回复根评论');
        }
        const created = (
          await createComment({
            body: {
              anchor_id: found.anchor.anchor_id,
              anchor_uuid: found.anchor.anchor_uuid,
              resource_id: found.anchor.resource_id,
              resource_type: found.anchor.resource_type,
              ext_data: found.anchor.ext_data,
              comment_text: text.commentText,
              at_list: text.atList,
              type: 2,
              parent_id: reply_to,
            },
            throwOnError: true,
          })
        ).data.result;
        invalidateBoardCommentCache();
        return { comment_id: created.comment_id };
      }

      if (!image_id || x === undefined || y === undefined) {
        throw new ToolError('新建评论需要 image_id、x、y；回复评论传 reply_to');
      }

      const [imagesBody, userBody, projectUsersBody] = await Promise.all([
        read(listProjectImagesOptions({ query: { project_id } })),
        read(getUserDetailOptions()),
        // 锚点 ext_data.user 需要团队昵称；查询失败时退回用户昵称
        read(listProjectUsernamesOptions({ query: { project_id } })).catch(() => undefined),
      ]);
      const project = imagesBody.data;
      const image = project.images.find((item) => item.id === image_id);
      if (!image) throw new ToolError(`画板不存在：${image_id}`);
      if (!image.latest_version) {
        throw new ToolError(`画板 ${image_id} 缺少版本信息，暂不支持在该节点新建评论`);
      }
      if (image.width <= 0 || image.height <= 0) {
        throw new ToolError(`画板 ${image_id} 尺寸无效`);
      }

      const position_x = (x - image.position_x) / image.width;
      const position_y = (y - image.position_y) / image.height;
      if (position_x < 0 || position_x > 1 || position_y < 0 || position_y > 1) {
        throw new ToolError(`坐标 (${x}, ${y}) 不在画板 ${image_id} 的范围内`);
      }

      const user = userBody.result;
      const member = projectUsersBody?.result.find((item) => item.id === user.id);
      const extData = {
        position_x,
        position_y,
        position: { x, y },
        image_id,
        version_id: image.latest_version,
        user: {
          id: user.id,
          name: user.name,
          nickname: member?.nickname || user.name,
          avatar: user.avatar,
          color: user.color,
        },
        content_text: text.plainText,
      };

      const created = (
        await createComment({
          body: {
            anchor_uuid: randomUUID(),
            resource_id: image.latest_version,
            resource_type: 3,
            group_id: project_id,
            group_type: 7,
            ext_data: JSON.stringify(extData),
            comment_text: text.commentText,
            at_list: text.atList,
            type: 1,
          },
          throwOnError: true,
        })
      ).data.result;

      invalidateBoardCommentCache();

      // 前端新建锚点后会把 comment_id 写进锚点 ext_data，这里保持一致；这步失败不影响评论已创建
      try {
        await updateCommentAnchor({
          body: {
            anchor_id: created.anchor_id,
            resource_id: image.latest_version,
            resource_type: 3,
            op_status: 1,
            ext_data: JSON.stringify({ ...extData, comment_id: created.comment_id }),
          },
          throwOnError: true,
        });
      } catch (error) {
        ToolResult.notice(
          `评论已创建（comment_id=${created.comment_id}），但把 comment_id 写回锚点 ext_data 失败：${error instanceof Error ? error.message : String(error)}`,
        );
      }

      return { comment_id: created.comment_id };
    }),
  );
}
