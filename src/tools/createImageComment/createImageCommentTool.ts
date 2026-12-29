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
import { loadDesignTree } from '../../lanhu/design/load';
import { duplicateLayerReason, indexLayerTree } from '../../lanhu/design/tree';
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
      '评论正文；@ 提及写成 @[昵称](用户 id)，用户 id 是 UUID（用 searchTeamUsers 查），如 @[Flycran](3f2504e0-4f89-41d3-9a0c-0305e82c3301)；工具会生成画板评论的 mention span 和 users_id；普通 @昵称 不会变成提及',
    ),
  reply_to: z
    .string()
    .min(1)
    .optional()
    .describe(
      '回复根评论：传根评论的 comment_id（来自 getDesignVdom 输出）；传了不需要 lid / x / y',
    ),
  lid: z
    .string()
    .min(1)
    .optional()
    .describe(
      '放评论的图层 id（来自 getDesignVdom 的 HTML）：评论自动落到该图层右上角。新建根评论优先用它，不用算 x / y',
    ),
  x: z
    .number()
    .optional()
    .describe(
      '新建根评论时的 x（px，卡片逻辑尺寸，范围 0 ~ listProjectImages 的 width，与 getDesignVdom 评论的 x 同坐标系）；传了 lid 就不需要',
    ),
  y: z
    .number()
    .optional()
    .describe(
      '新建根评论时的 y（px，卡片逻辑尺寸，范围 0 ~ listProjectImages 的 height，与 getDesignVdom 评论的 y 同坐标系）；传了 lid 就不需要',
    ),
  no_cache,
});

export type createImageCommentParams = z.output<typeof inputSchema>;

/** 按 lid 取图层在设计坐标里的右上角，换算成接口要的 0~1 百分比（节点超出画板时钳到边界）。 */
async function layerCornerPosition(projectId: string, imageId: string, lid: string) {
  const { tree } = await loadDesignTree(projectId, imageId);
  const designWidth = tree.width ?? 0;
  const designHeight = tree.height ?? 0;
  if (designWidth <= 0 || designHeight <= 0) throw new ToolError(`画板 ${imageId} 尺寸无效`);

  const { byId, duplicated } = indexLayerTree(tree);
  if (duplicated.has(lid)) throw new ToolError(duplicateLayerReason());
  const node = byId.get(lid);
  if (!node) throw new ToolError(`图层不存在：${lid}`);
  const width = node.width ?? 0;
  const height = node.height ?? 0;
  if (width <= 0 || height <= 0) throw new ToolError(`图层 ${lid} 缺少有效尺寸`);

  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  return {
    position_x: clamp(((node.left ?? 0) + width) / designWidth),
    position_y: clamp((node.top ?? 0) / designHeight),
  };
}

/** 越界时才拉设计源，把设计坐标尺寸也带进报错；拉取失败不影响原报错。 */
async function designSizeText(projectId: string, imageId: string): Promise<string> {
  try {
    const { tree } = await loadDesignTree(projectId, imageId);
    return `，设计坐标 ${tree.width ?? 0}×${tree.height ?? 0}`;
  } catch {
    return '';
  }
}

export function createImageCommentTool(server: McpServer) {
  server.registerTool(
    'createImageComment',
    {
      title: 'createImageComment',
      description: createImageCommentDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, image_id, content, reply_to, lid, x, y }) => {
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
        if (lid !== undefined || x !== undefined || y !== undefined) {
          throw new ToolError('回复评论不需要 lid / x / y');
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

      let position: { position_x: number; position_y: number };
      if (lid !== undefined) {
        if (x !== undefined || y !== undefined) {
          throw new ToolError('传了 lid 就不需要 x / y');
        }
        position = await layerCornerPosition(project_id, image_id, lid);
      } else {
        if (x === undefined || y === undefined) {
          throw new ToolError(
            '新建评论需要 lid（图层右上角），或 x、y（卡片逻辑尺寸 px）；回复评论传 reply_to',
          );
        }
        if (image.width <= 0 || image.height <= 0) {
          throw new ToolError(`画板 ${image_id} 尺寸无效`);
        }
        if (x < 0 || x > image.width || y < 0 || y > image.height) {
          throw new ToolError(
            `坐标 (${x}, ${y}) 不在画板 ${image_id} 的范围内：卡片逻辑尺寸 ${image.width}×${image.height}${await designSizeText(project_id, image_id)}`,
          );
        }
        position = { position_x: x / image.width, position_y: y / image.height };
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
        position_x: position.position_x,
        position_y: position.position_y,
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
