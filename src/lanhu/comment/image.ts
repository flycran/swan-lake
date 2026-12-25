/**
 * 画板评论（`/api/project/comment`）的读取辅助。
 *
 * 写接口（PUT / DELETE / 回复）认的 `comment_id` 是创建时客户端传入的 id，即 `GET /api/project/comment` 返回的 `id`；
 * `GET /api/project/image` 的 `versions[].comments[].id` 是另一套只读 id，不能用于写入。
 */
import type { CreateImageCommentData, DesignComment } from '../../api';
import { createImageComment, listImageComments } from '../../api';
import { ToolError } from '../../tool-result';

/** 读取画板评论树；`versionId` 在本地按版本过滤（接口的 `vid` 参数实测不生效）。 */
export async function loadImageComments(
  imageId: string,
  versionId?: string,
): Promise<DesignComment[]> {
  const res = await listImageComments({
    query: { image_id: imageId, all: 'true', page: 1, pageSize: 10000 },
  });
  if (res.error) throw new ToolError(`拉取画板评论失败：${describeError(res.error)}`);
  const data = res.data;
  if (!data) throw new ToolError('画板评论接口未返回内容');
  const comments = data.result;
  if (!versionId) return comments;
  return comments.filter((comment) => {
    const id = comment.version?.version_id;
    return !id || id === versionId;
  });
}

/** 创建画板评论或回复；返回创建后的整张画板评论树（新评论 id 回显请求里的 comment_id）。 */
export async function postImageComment(
  body: CreateImageCommentData['body'],
): Promise<DesignComment[]> {
  const res = await createImageComment({ body });
  if (res.error) throw new ToolError(`创建画板评论失败：${describeError(res.error)}`);
  return res.data?.result ?? [];
}

export interface LocatedImageComment {
  comment: DesignComment;
  /** 评论是回复时，它所属的根评论。 */
  parent?: DesignComment;
}

/** 按 comment_id 在评论树里找评论（根评论或回复）。 */
export function findImageComment(
  comments: readonly DesignComment[],
  commentId: string,
): LocatedImageComment | undefined {
  for (const comment of comments) {
    if (comment.id === commentId) return { comment };
    const reply = comment.replies.find((item) => item.id === commentId);
    if (reply) return { comment: reply, parent: comment };
  }
  return undefined;
}

/** 非封套接口的 HTTP 错误体形如 `{code, msg}`，取 msg 给调用方。 */
export function describeError(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>;
    const code = record.code === undefined ? '' : String(record.code);
    const msg = typeof record.msg === 'string' ? record.msg : '';
    if (code || msg) return [code, msg].filter(Boolean).join(' ');
  }
  return String(error);
}
