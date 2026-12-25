import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import type { DesignComment } from '../../api';
import { downloadDesignImage } from '../../lanhu/asset/download';
import { supportsCodegen } from '../../lanhu/codegen/model';
import { loadImageComments } from '../../lanhu/comment/image';
import { normalizeImageCommentText } from '../../lanhu/comment/text';
import { tryGetCurrentUserId } from '../../lanhu/comment/user';
import { loadDesignTree } from '../../lanhu/design/load';
import { formatHtml } from '../../lanhu/render/format';
import { buildVirtualDOM, type LanhuDocument } from '../../lanhu/render/vdom';
import { ToolResult, toolWrap } from '../../tool-result';
import { resolveImageTarget } from '../../utils/designTarget';
import { css_vars, image_id, name, no_cache, project_id } from '../../utils/schema';
import getDesignVdomDescription from './getDesignVdom.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  include_image: z
    .boolean()
    .default(true)
    .describe('是否同时返回设计图底图（默认返回；关闭后只返回 vdom）'),
  include_name: z
    .boolean()
    .default(true)
    .describe(
      '是否输出 VDOM 的 name 属性（默认输出）；关闭可减少上下文，仅适合粗略查看结构，不适合还原 UI',
    ),
  include_style: z
    .boolean()
    .default(true)
    .describe(
      '是否输出 VDOM 的 style 属性和 token 样式声明（默认输出）；关闭可减少上下文，仅适合粗略查看结构，不适合还原 UI',
    ),
  comments: z
    .enum(['none', 'unread', 'read', 'all'])
    .default('unread')
    .describe(
      '评论返回模式：none 不返回评论；unread（默认）只返回未读，read 只返回已读，all 返回全部并额外输出 read',
    ),
  css_vars,
  no_cache,
});

export type getDesignVdomParams = z.output<typeof inputSchema>;

type VdomReply = {
  id: string;
  name: string;
  content: string;
  date?: string;
  /** 是否当前登录用户发的评论 */
  from_self: boolean;
  read?: boolean;
  replies?: VdomReply[];
};

type VdomComment = VdomReply & {
  x: number;
  y: number;
  lid?: string;
};

interface Size {
  width: number;
  height: number;
}

/** 百分比 → 像素坐标。评论对外用卡片逻辑尺寸，`lid` 命中用设计坐标，两者只差一个百分比。 */
function toPoint(comment: DesignComment, size: Size) {
  return {
    x: Math.trunc((comment.position_x ?? 0) * size.width),
    y: Math.trunc((comment.position_y ?? 0) * size.height),
  };
}

function toVdomReply(
  comment: DesignComment,
  includeRead: boolean,
  currentUserId: string | undefined,
): VdomReply {
  const date =
    comment.create_time === undefined
      ? undefined
      : new Date(comment.create_time * 1000).toISOString();
  const value: VdomReply = {
    id: comment.id,
    name: comment.user.name,
    content: normalizeImageCommentText(comment),
    date,
    from_self: comment.user.id === currentUserId,
  };

  if (includeRead) value.read = comment.read === true;
  if (comment.replies.length > 0) {
    value.replies = comment.replies.map((reply) => toVdomReply(reply, includeRead, currentUserId));
  }
  return value;
}

function toVdomComment(
  comment: DesignComment,
  document: LanhuDocument,
  card: Size,
  design: Size,
  includeRead: boolean,
  currentUserId: string | undefined,
): VdomComment {
  const { x, y } = toPoint(comment, card);
  const hit = toPoint(comment, design);
  return {
    ...toVdomReply(comment, includeRead, currentUserId),
    x,
    y,
    lid: document.elementFromPoint(hit.x, hit.y)?.lid,
  };
}

function selectComments(comments: readonly DesignComment[], mode: 'unread' | 'read' | 'all') {
  if (mode === 'all') return [...comments];
  return comments.filter((comment) =>
    mode === 'read' ? comment.read === true : comment.read !== true,
  );
}

export function getDesignVdomTool(server: McpServer) {
  server.registerTool(
    'getDesignVdom',
    {
      description: getDesignVdomDescription,
      inputSchema,
    },
    toolWrap(
      async ({
        project_id,
        image_id,
        name,
        include_image,
        include_name,
        include_style,
        comments,
        css_vars,
      }) => {
        const target = await resolveImageTarget({ project_id, image_id, name });
        const { info, version, tree } = await loadDesignTree(project_id, target.imageId);
        const document = buildVirtualDOM(tree, {
          cssVars: css_vars && include_style,
          includeName: include_name,
          includeStyle: include_style,
        });
        const root = document.artboardElement;
        if (include_image && version.url) {
          const asset = await downloadDesignImage(version.url, { designWidth: tree.width }, 1);
          ToolResult.image(asset.data, asset.mimeType);
        }
        ToolResult.code(formatHtml(document.body), 'html');
        const design = { width: tree.width ?? 0, height: tree.height ?? 0 };
        const card = { width: info.width ?? 0, height: info.height ?? 0 };
        ToolResult.notice(
          `画板尺寸：设计坐标 ${design.width}×${design.height}，卡片逻辑尺寸 ${card.width}×${card.height}`,
        );
        if (comments !== 'none') {
          try {
            const [versionComments, currentUserId] = await Promise.all([
              loadImageComments(target.imageId, version.id),
              tryGetCurrentUserId(),
            ]);
            const vdomComments = selectComments(versionComments, comments).map((comment) =>
              toVdomComment(comment, document, card, design, comments === 'all', currentUserId),
            );
            ToolResult.code(JSON.stringify(vdomComments, null, 2), 'json');
          } catch (error) {
            // 评论读取失败只降级评论块，已经生成的底图和 vdom 照常返回
            ToolResult.code('[]', 'json');
            ToolResult.notice(
              `读取画板评论失败：${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
        if (supportsCodegen(info)) {
          ToolResult.notice(
            '当前画板已开启设计图转代码，需要直接生成 HTML / CSS / Tailwind 代码时可调用 `generateDesignCode`。',
          );
        }
      },
    ),
  );
}
