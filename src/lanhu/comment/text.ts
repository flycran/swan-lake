/**
 * 评论正文的归一化（读取）与生成（写入）。
 *
 * 两套评论系统的正文都是富文本 HTML，但 @ 提及的 span 写法不同：
 * - 总看板评论：`<span data-type="mention" class="lh-comment-mention" data-id="<用户 id>" data-label="<昵称>">@<昵称></span>`
 * - 画板评论：`<span contenteditable="false" lh-user-id="<用户 id>">@<昵称></span>`
 *
 * 对调用方统一用 `@[昵称](用户 id)` 表示提及：读取时归一化成这个形式，写入时再按系统生成对应 HTML。
 */
import { parseHTML } from 'linkedom';
import { grammar } from 'ohm-js';
import { escapeHtml } from '../../utils/html';

type CommentSegment =
  | { type: 'text'; text: string }
  | { type: 'mention'; id: string; label: string };

/**
 * `@[昵称](用户 id)` 语法：
 * - 昵称取到未转义的 `]` 为止，`\]`、`\\` 分别是字面量 `]`、`\`，其余字符（含 `[`、`(`、`)`、`@`、空白）原样
 * - 用户 id 必须是 UUID（8-4-4-4-12 位十六进制，大小写不限）；不是 UUID 的 `@[...]` 按普通文本处理
 * - 其余都是普通文本
 */
const mentionGrammar = grammar(String.raw`
  MentionText {
    document = (mention | textChar)*
    mention  = "@[" name "]" "(" uuid ")"
    name     = nameChar+
    nameChar = escape | ~"]" any
    escape   = "\\]" | "\\\\"
    uuid     = hex8 "-" hex4 "-" hex4 "-" hex4 "-" hex12
    hex8     = hex4 hex4
    hex12    = hex4 hex4 hex4
    hex4     = hexDigit hexDigit hexDigit hexDigit
    textChar = any
  }
`);

const mentionSemantics = mentionGrammar
  .createSemantics()
  .addOperation<CommentSegment[]>('toCommentSegments', {
    document(parts) {
      const segments: CommentSegment[] = [];
      for (const part of parts.children) {
        if (part.ctorName === 'mention') {
          segments.push(...part.toCommentSegments());
        } else {
          // textChar 每次只匹配一个字符，相邻的合并成一段文本
          const last = segments.at(-1);
          if (last?.type === 'text') last.text += part.sourceString;
          else segments.push({ type: 'text', text: part.sourceString });
        }
      }
      return segments;
    },

    mention(_at, name, _closeBracket, _openParen, uuid, _closeParen) {
      return [
        {
          type: 'mention',
          id: uuid.sourceString,
          label: unescapeMentionName(name.sourceString),
        },
      ];
    },
  });

/** 昵称里的转义：`\]` → `]`，`\\` → `\`，其它字符原样（包括单独的 `\`）。 */
function unescapeMentionName(raw: string): string {
  return raw.replace(/\\([\\\]])/g, '$1');
}

/** 把昵称写进 `@[昵称](用户 id)`：`\` → `\\`，`]` → `\]`。 */
function escapeMentionName(name: string): string {
  return name.replaceAll('\\', '\\\\').replaceAll(']', '\\]');
}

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
  const segments = parseCommentContent(content);
  const rich = segments
    .map((segment) => {
      if (segment.type === 'text') return escapeHtml(segment.text).replaceAll('\n', '<br>');
      if (!userIds.includes(segment.id)) userIds.push(segment.id);
      const label = escapeHtml(segment.label);
      return `<span contenteditable="false" lh-user-id="${escapeHtml(segment.id)}">@${label}</span>`;
    })
    .join('');
  const plain = segments
    .map((segment) => (segment.type === 'text' ? segment.text : `@${segment.label}`))
    .join('');
  return { content: plain, contentRichText: rich, userIds };
}

function parseCommentContent(content: string): CommentSegment[] {
  return mentionSemantics(mentionGrammar.match(content)).toCommentSegments();
}

function normalizeCommentHtml(html: string): string {
  const { document } = parseHTML(`<!DOCTYPE html><html><body>${html}</body></html>`);
  for (const span of document.querySelectorAll('span')) {
    // 总看板提及是 `data-type="mention"` + `data-id`；画板提及只带 `lh-user-id`；其它 span 不处理
    const mentionId =
      span.getAttribute('data-type') === 'mention' ? span.getAttribute('data-id') : null;
    const id = mentionId ?? span.getAttribute('lh-user-id');
    if (!id) continue;
    const label = span.getAttribute('data-label') ?? (span.textContent ?? '').replace(/^@/, '');
    span.replaceWith(`@[${escapeMentionName(label.trim())}](${id})`);
  }
  for (const br of document.querySelectorAll('br')) br.replaceWith('\n');
  for (const block of document.querySelectorAll('p, div, li')) block.append('\n');

  return (document.body?.textContent ?? '')
    .replaceAll('\u00a0', ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}
