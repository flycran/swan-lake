/**
 * 画板评论（`/api/project/comment`）的读取辅助。
 *
 * 写接口（PUT / DELETE / 回复）认的 `comment_id` 是创建时客户端传入的 id，即 `GET /api/project/comment` 返回的 `id`；
 * `GET /api/project/image` 的 `versions[].comments[].id` 是另一套只读 id，不能用于写入。
 */
import type { CreateImageCommentData, DesignComment } from '../../api';
import { createImageComment, updateImageComment } from '../../api';
import { listImageCommentsOptions } from '../../api/@tanstack/react-query.gen';
import { ToolError } from '../../tool-result';
import { invalidateOperations, read, runWithoutCacheRead } from '../api/query-client';

/** 读取画板评论树；`versionId` 在本地按版本过滤（接口的 `vid` 参数实测不生效）。 */
export async function loadImageComments(
  imageId: string,
  versionId?: string,
): Promise<DesignComment[]> {
  const body = await read(
    listImageCommentsOptions({
      query: { image_id: imageId, all: 'true', page: 1, pageSize: 10000 },
    }),
  );
  const comments = body.result;
  if (!versionId) return comments;
  return comments.filter((comment) => {
    const id = comment.version.version_id;
    return !id || id === versionId;
  });
}

/** 写操作前重新读取画板评论：跳过缓存读取，避免刚创建的评论被旧缓存挡住。 */
export function loadFreshImageComments(imageId: string): Promise<DesignComment[]> {
  return runWithoutCacheRead(() => loadImageComments(imageId));
}

/** 写完画板评论后让读缓存失效。 */
export function invalidateImageCommentCache(): void {
  invalidateOperations(['listImageComments']);
}

/** 创建画板评论或回复；返回创建后的整张画板评论树（新评论 id 回显请求里的 comment_id）。 */
export async function postImageComment(
  body: CreateImageCommentData['body'],
): Promise<DesignComment[]> {
  const { data } = await createImageComment({ body, throwOnError: true });
  return data.result;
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

/** 把画板根评论标记为已读（`read: true`）；回复无法标记已读。写后让画板评论的读缓存失效。 */
export async function markImageCommentRead(params: {
  project_id: string;
  comment_id: string;
  team_id?: string;
}): Promise<void> {
  await updateImageComment({
    body: {
      project_id: params.project_id,
      comment_id: params.comment_id,
      read: true,
      update_time: 1,
      ...(params.team_id ? { team_id: params.team_id } : {}),
    },
    throwOnError: true,
  });
  invalidateImageCommentCache();
}
