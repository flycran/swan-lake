/**
 * 评论正文的归一化（读取）与生成（写入）。
 *
 * 两套评论系统的正文都是富文本 HTML，但 @ 提及的 span 写法不同：
 * - 总看板评论：`<span data-type="mention" class="lh-comment-mention" data-id="<用户 id>" data-label="<昵称>">@<昵称></span>`
 * - 画板评论：`<span contenteditable="false" lh-user-id="<用户 id>">@<昵称></span>`
 *
 * 对调用方统一用 `@[昵称](用户 id)` 表示提及：读取时归一化成这个形式，写入时再按系统生成对应 HTML。
 */
import { decodeHtmlEntities, escapeHtml } from '../../utils/html';

/** `@[昵称](用户 id)`：昵称不含 `]` 和换行，用户 id 不含空白和 `)`。 */
const MENTION_MARK = /@\[([^\]\n]+)\]\(([^)\s]+)\)/g;

/** 读取归一化：总看板评论 `comment_text` 转成纯文本（提及写成 `@[昵称](用户 id)`）。 */
export function normalizeBoardCommentText(html: string): string {
  return normalizeCommentHtml(html);
}

/** 读取归一化：画板评论优先 `content_rich_text`，没有可见文字（空 / `<br>`）时回退纯文本 `content`。 */
export function normalizeImageCommentText(comment: {
  content: string;
  content_rich_text?: string;
}): string {
  const rich = comment.content_rich_text ? normalizeCommentHtml(comment.content_rich_text) : '';
  return rich || comment.content.trim();
}

export interface BoardCommentText {
  /** `comment_text`：`<p>` 段落 + 提及 span */
  commentText: string;
  /** `at_list`：被提及用户 id，去重 */
  atList: string[];
  /** 纯文本快照，写入锚点 `ext_data.content_text` */
  plainText: string;
}

/** 写入：把 `@[昵称](用户 id)` 正文转成总看板评论的 `comment_text` 与 `at_list`。 */
export function buildBoardCommentText(content: string): BoardCommentText {
  const atList: string[] = [];
  const plainParts: string[] = [];
  const inline = parseCommentContent(content)
    .map((segment) => {
      if (segment.type === 'text') {
        plainParts.push(segment.text);
        return escapeHtml(segment.text);
      }
      if (!atList.includes(segment.id)) atList.push(segment.id);
      plainParts.push(`@${segment.label}`);
      const label = escapeHtml(segment.label);
      return `<span data-type="mention" class="lh-comment-mention" data-id="${escapeHtml(segment.id)}" data-label="${label}">@${label}</span>`;
    })
    .join('');

  const commentText = inline
    .split('\n')
    .map((line) => `<p>${line}</p>`)
    .join('');
  return { commentText, atList, plainText: plainParts.join('').trim() };
}

export interface ImageCommentText {
  /** 纯文本 `content` */
  content: string;
  /** 富文本 `content_rich_text` */
  contentRichText: string;
  /** `users_id`：被提及用户 id，去重 */
  userIds: string[];
}

/** 写入：把 `@[昵称](用户 id)` 正文转成画板评论的 `content` / `content_rich_text` / `users_id`。 */
export function buildImageCommentText(content: string): ImageCommentText {
  const userIds: string[] = [];
  const rich = parseCommentContent(content)
    .map((segment) => {
      if (segment.type === 'text') return escapeHtml(segment.text).replaceAll('\n', '<br>');
      if (!userIds.includes(segment.id)) userIds.push(segment.id);
      const label = escapeHtml(segment.label);
      return `<span contenteditable="false" lh-user-id="${escapeHtml(segment.id)}">@${label}</span>`;
    })
    .join('');

  // 纯文本 version：<br> 转换行、&nbsp; 变空格、去标签，再把实体还原成纯文本
  const plain = decodeHtmlEntities(
    rich
      .replace(/<br\s*\/?>/gi, '\n')
      .replaceAll('&nbsp;', ' ')
      .replace(/<[^>]*>/g, ''),
  );
  return { content: plain, contentRichText: rich, userIds };
}

type CommentSegment =
  | { type: 'text'; text: string }
  | { type: 'mention'; id: string; label: string };

function parseCommentContent(content: string): CommentSegment[] {
  const segments: CommentSegment[] = [];
  let last = 0;
  for (const match of content.matchAll(MENTION_MARK)) {
    const index = match.index ?? 0;
    if (index > last) segments.push({ type: 'text', text: content.slice(last, index) });
    segments.push({ type: 'mention', id: match[2]!, label: match[1]! });
    last = index + match[0].length;
  }
  if (last < content.length) segments.push({ type: 'text', text: content.slice(last) });
  return segments;
}

function normalizeCommentHtml(html: string): string {
  const withMentions = html.replace(/<span\b[^>]*>([\s\S]*?)<\/span>/gi, (span, inner: string) => {
    const id = attribute(span, 'data-id') ?? attribute(span, 'lh-user-id');
    if (!id) return span;
    const label = attribute(span, 'data-label') ?? stripTags(inner).replace(/^@/, '');
    return `@[${decodeHtmlEntities(label).trim()}](${id})`;
  });

  return decodeHtmlEntities(
    withMentions
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li)>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
  )
    .replaceAll('&nbsp;', ' ')
    .replaceAll('\u00a0', ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function attribute(tag: string, name: string): string | undefined {
  return new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
}

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}
