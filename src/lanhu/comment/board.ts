/**
 * 总看板评论（`/api/comment/v1/*`）的读取辅助。
 */
import type { CommentAnchor, CommentItem } from '../../api';
import { listCommentsByResourcesOptions } from '../../api/@tanstack/react-query.gen';
import { invalidateOperations, read, runWithoutCacheRead } from '../api/query-client';

/** 项目级查询一次取回全部锚点与评论；契约没有 all / no-limit 参数。 */
const PER_PAGE = Number.MAX_SAFE_INTEGER;

export interface ProjectComments {
  anchors: CommentAnchor[];
  comments: CommentItem[];
}

/** 读取项目全部总看板评论（锚点 + 根评论/回复）。 */
export async function loadProjectComments(projectId: string): Promise<ProjectComments> {
  const body = await read(
    listCommentsByResourcesOptions({
      body: {
        resources: [
          { resource_id: projectId, resource_type: 7, group_id: projectId, group_type: 7 },
        ],
        per_page: PER_PAGE,
        page_num: 1,
      },
    }),
  );
  return { anchors: body.result.anchors, comments: body.result.comments };
}

/** 写操作前重新读取评论：跳过缓存读取，避免刚创建的评论被旧缓存挡住。 */
export function loadFreshProjectComments(projectId: string): Promise<ProjectComments> {
  return runWithoutCacheRead(() => loadProjectComments(projectId));
}

/** 写完评论后让总看板评论的读缓存失效。 */
export function invalidateBoardCommentCache(): void {
  invalidateOperations(['listCommentAnchors', 'listCommentsByAnchors', 'listCommentsByResources']);
}

export interface LocatedBoardComment {
  anchor: CommentAnchor;
  comment: CommentItem;
}

/** 按 comment_id 找到评论（根评论或回复）及其所属锚点。 */
export function findBoardComment(
  source: ProjectComments,
  commentId: string,
): LocatedBoardComment | undefined {
  const comment = source.comments.find((item) => item.comment_id === commentId);
  if (!comment) return undefined;
  const anchor = source.anchors.find((item) => item.anchor_id === comment.anchor_id);
  return anchor ? { anchor, comment } : undefined;
}
