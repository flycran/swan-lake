import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import type { DesignComment } from '../../api';
import { downloadDesignImage } from '../../lanhu/asset/download';
import { supportsCodegen } from '../../lanhu/codegen/model';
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
  read?: boolean;
  replies?: VdomReply[];
};

type VdomComment = VdomReply & {
  x: number;
  y: number;
  lid?: string;
};

interface BoardSize {
  width: number;
  height: number;
}

function toBoardPoint(comment: DesignComment, board: BoardSize) {
  return {
    x: Math.trunc((comment.position_x ?? 0) * board.width),
    y: Math.trunc((comment.position_y ?? 0) * board.height),
  };
}

function toVdomReply(comment: DesignComment, includeRead: boolean): VdomReply {
  const date =
    comment.create_time === undefined
      ? undefined
      : new Date(comment.create_time * 1000).toISOString();
  const value: VdomReply = {
    id: comment.id,
    name: comment.user.name,
    content: commentContent(comment),
    date,
  };

  if (includeRead) value.read = comment.read === true;
  if (comment.replies.length > 0) {
    value.replies = comment.replies.map((reply) => toVdomReply(reply, includeRead));
  }
  return value;
}

function toVdomComment(
  comment: DesignComment,
  document: LanhuDocument,
  board: BoardSize,
  includeRead: boolean,
): VdomComment {
  const { x, y } = toBoardPoint(comment, board);
  return {
    ...toVdomReply(comment, includeRead),
    x,
    y,
    lid: document.elementFromPoint(x, y)?.lid,
  };
}

/** 画板评论正文取富文本 HTML（@ 提及在 span 里）；空 contenteditable 会传 `<br>`，此时回退纯文本 content。 */
function commentContent(comment: DesignComment): string {
  const rich = comment.content_rich_text;
  return rich && rich !== '<br>' ? rich : comment.content;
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
        const board = { width: tree.width ?? 0, height: tree.height ?? 0 };
        if (comments !== 'none') {
          const vdomComments = selectComments(version.comments ?? [], comments).map((comment) =>
            toVdomComment(comment, document, board, comments === 'all'),
          );
          ToolResult.code(JSON.stringify(vdomComments, null, 2), 'json');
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
