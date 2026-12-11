import type { CommentAnchor, EnvelopeOfMultiInfo, ImageSummary } from '../../api';
import { groupBoardImages, normalizeBoardGroups } from './boardGrouping';
import { formatBoardMermaid } from './boardMermaid';
import {
  type BoardBounds,
  type BoardComment,
  type BoardGroupWithRows,
  type BoardItem,
  type BoardLayout,
  type BoardLink,
  toBoardComments,
  toBoardItems,
  toBoardLinks,
} from './boardModel';
import { partitionBoardRows } from './boardRows';

export { groupByProjectSectors, groupVisually } from './boardGrouping';
export type {
  BoardBounds,
  BoardCardExtra,
  BoardComment,
  BoardCommentKind,
  BoardGroup,
  BoardGrouping,
  BoardGroupWithRows,
  BoardItem,
  BoardItemKind,
  BoardLayout,
  BoardLink,
  BoardRow,
  RawBoardGroup,
  RawBoardGrouping,
} from './boardModel';
export { partitionBoardRows } from './boardRows';

export interface BoardMapOptions {
  /** 供 sector 分支在分组层内部读取 project_sectors。 */
  project_id: string;
  /** 默认走 project_sectors；显式选择视觉自动分组时才使用坐标聚类。 */
  grouping: 'sector' | 'visual';
  anchors: readonly CommentAnchor[];
  links: NonNullable<NonNullable<EnvelopeOfMultiInfo['result']>['links']>;
  /** 仅 visual 分支生效：具体分组间距阈值。 */
  gap?: number;
  search?: string;
}

export interface BoardMapResult {
  /** Mermaid flowchart。 */
  mermaid: string;
  /** 分组方法产出经过独立行划分后的统一下游模型。 */
  layout: BoardLayout;
  groupingMethod: 'sector' | 'visual';
  items: BoardItem[];
  links: BoardLink[];
  comments: BoardComment[];
  boardCount: number;
  groupCount: number;
  linkCount: number;
  commentCount: number;
  gap?: number;
}

export async function buildBoardMap(
  images: ImageSummary[],
  projectName: string,
  options: BoardMapOptions,
): Promise<BoardMapResult> {
  const items = toBoardItems(images);
  const groupingMethod = options.grouping;
  const rawGroups = await groupBoardImages(options.project_id, images, {
    grouping: groupingMethod,
    gap: options.gap,
  });
  const itemById = new Map(items.map((item) => [item.id, item]));
  const grouping = normalizeBoardGroups(rawGroups, itemById);
  const layout = partitionBoardRows(grouping);

  const links = toBoardLinks(options.links);
  const comments = toBoardComments(options.anchors, items);
  const itemIds = new Set(items.map((item) => item.id));
  for (const link of links) {
    if (!itemIds.has(link.from)) {
      throw new RangeError(`连线引用了不存在的 image：${link.from}`);
    }
    if (!itemIds.has(link.to)) {
      throw new RangeError(`连线引用了不存在的 image：${link.to}`);
    }
  }

  const search = options.search?.trim();
  const shownGroups = search
    ? layout.groups
        .map((group, index) => ({ group, index }))
        .filter(({ group }) => groupMatches(group, search))
    : layout.groups.map((group, index) => ({ group, index }));
  const shownIds = new Set(shownGroups.flatMap(({ group }) => group.items.map((item) => item.id)));
  const shownLinks = search
    ? links.filter((link) => shownIds.has(link.from) && shownIds.has(link.to))
    : links;
  const shownComments = search
    ? comments.filter((comment) => comment.imageId !== undefined && shownIds.has(comment.imageId))
    : comments;

  const mermaid = formatBoardMermaid(
    { groups: shownGroups.map(({ group }) => group) },
    shownLinks,
    shownComments,
    shownGroups.map(({ index }) => index),
  );

  return {
    mermaid,
    layout,
    groupingMethod,
    items,
    links,
    comments,
    boardCount: items.length,
    groupCount: layout.groups.length,
    linkCount: links.length,
    commentCount: comments.length,
    ...(groupingMethod === 'visual' ? { gap: options.gap ?? undefined } : {}),
  };
}

function groupMatches(group: BoardGroupWithRows, search: string): boolean {
  return group.label.includes(search) || group.items.some((item) => matchesItem(item, search));
}

function matchesItem(item: BoardItem, search: string): boolean {
  return (
    item.name.includes(search) ||
    item.id.includes(search) ||
    (item.card?.title?.includes(search) ?? false) ||
    (item.card?.description?.includes(search) ?? false) ||
    (item.card?.url?.includes(search) ?? false)
  );
}
