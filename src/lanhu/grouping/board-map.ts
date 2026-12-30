import { z } from 'zod/v4';
import type {
  CommentItem,
  CommentResourceMulti,
  ImageSummary,
  ProjectMultiInfo,
  ProjectSectors,
} from '../../api';
import { decodeHtmlEntities } from '../../utils/html';
import { supportsCodegen } from '../codegen/model';
import { normalizeBoardCommentText } from '../comment/text';
import { type GroupedImages, groupItemsByGrid } from './group';

export interface BoardMapLink {
  id: string;
  from: string;
  to: string;
}

/** 评论接口一次返回的锚点与评论（根评论和回复混排）。 */
export type BoardMapCommentSource = Pick<CommentResourceMulti, 'anchors' | 'comments'>;

/** 回复只带评论信息；顶层评论额外带所属画板和坐标。 */
export interface BoardMapReply {
  id: string;
  name: string;
  content: string;
  date: string;
  /** 是否当前登录用户发的评论 */
  from_self: boolean;
  replies?: BoardMapReply[];
}

export interface BoardMapComment extends BoardMapReply {
  imageId: string;
  x: number;
  y: number;
}

export interface BoardMapFilter {
  search?: string;
  image_id?: string;
  /** 全量分组编号，例如 G1。 */
  group?: string;
}

export type BoardMapSectorInput = ProjectSectors['sectors'][number];

interface BoardMapBaseOptions extends BoardMapFilter {
  links?: readonly BoardMapLinkInput[];
  /** 仅在 search 筛选时需要；sector 名称命中后，其全部 images 都算搜索命中。 */
  sectors?: readonly BoardMapSectorInput[];
}

/** 评论数据及归属判断所需信息；有评论时必须带当前用户 id，未知归属不能输出为 `from_self: false` */
export type BoardMapCommentOptions =
  | { comments?: undefined; currentUserId?: undefined; userNames?: undefined }
  | {
      comments: BoardMapCommentSource;
      /** 当前登录用户 id，用于给评论标记 `from_self` */
      currentUserId: string;
      /** 项目成员 id → 显示名（团队昵称优先），用于把评论的 `create_by` 解析成作者名 */
      userNames?: ReadonlyMap<string, string>;
    };

export type BoardMapOptions = BoardMapBaseOptions & BoardMapCommentOptions;

export type BoardMapLinkInput = NonNullable<ProjectMultiInfo['links']>[number];

export interface BoardMapBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface BoardMapGroup {
  label: string;
  group: GroupedImages;
  bounds: BoardMapBounds;
  rows: string[];
  nearby: BoardMapNearbyGroup[];
}

export interface BoardMapNearbyGroup {
  label: string;
  direction: Direction;
  distance: number;
  /** 只有邻组未进入筛选结果时才输出。 */
  images?: string[];
}

export type Direction =
  | 'top'
  | 'top-right'
  | 'right'
  | 'bottom-right'
  | 'bottom'
  | 'bottom-left'
  | 'left'
  | 'top-left';

export interface BoardMapResult {
  markdown: string;
  groups: BoardMapGroup[];
  selectedImages: ImageSummary[];
  links: BoardMapLink[];
  comments: BoardMapComment[];
}

const DIRECTIONS: readonly Direction[] = [
  'right',
  'bottom-right',
  'bottom',
  'bottom-left',
  'left',
  'top-left',
  'top',
  'top-right',
];

export function buildBoardMap(
  rawImages: readonly ImageSummary[],
  options: BoardMapOptions = {},
): BoardMapResult {
  // 总看板依赖几何计算；非法坐标会让网格、距离和 Markdown 输出全部失效。
  const images = validateImages(rawImages);
  const allGroups = groupItemsByGrid(images, { eps: 5 });
  const labels = allGroups.map((_, index) => `G${index + 1}`);
  const selected = selectGroups(allGroups, labels, options);
  const selectedIndexes = selected.map((entry) => entry.index);
  const selectedIndexesSet = new Set(selectedIndexes);
  const selectedImages = selected.flatMap((entry) => entry.group.items);
  const selectedImageIds = new Set(selectedImages.map((item) => item.id));

  const links = options.links ? filterLinks(options.links, selectedImageIds) : [];
  const comments = options.comments
    ? buildComments(options.comments, selectedImages, options.currentUserId, options.userNames)
    : [];

  const groups = selected.map(({ group, index }) => {
    const bounds = groupBounds(group);
    return {
      label: labels[index]!,
      group,
      bounds,
      rows: formatRows(group),
      nearby: nearbyGroups(allGroups, labels, index, selectedIndexesSet),
    };
  });

  return {
    markdown: formatMarkdown(groups, links, comments),
    groups,
    selectedImages,
    links,
    comments,
  };
}

function validateImages(images: readonly ImageSummary[]): ImageSummary[] {
  const seenIds = new Set<string>();
  return images.map((item, index) => {
    const id = item.id?.trim() || `#${index + 1}`;
    for (const [field, value] of [
      ['position_x', item.position_x],
      ['position_y', item.position_y],
      ['width', item.width],
      ['height', item.height],
    ] as const) {
      if (!Number.isFinite(value)) {
        throw new RangeError(`${id}.${field} 必须是有限数字`);
      }
    }
    if (item.width <= 0 || item.height <= 0) {
      throw new RangeError(`${id}.width 和 ${id}.height 必须大于 0`);
    }
    if (!item.id?.trim()) {
      throw new RangeError(`第 ${index + 1} 个 image 缺少 id`);
    }
    if (seenIds.has(item.id)) {
      throw new RangeError(`image id 重复：${item.id}`);
    }
    seenIds.add(item.id);
    return item;
  });
}

interface SelectedGroup {
  index: number;
  label: string;
  group: GroupedImages;
}

function selectGroups(
  groups: readonly GroupedImages[],
  labels: readonly string[],
  filter: BoardMapOptions,
): SelectedGroup[] {
  const entries = groups.map((group, index) => ({
    index,
    label: labels[index]!,
    group,
  }));

  const group = filter.group?.trim();
  if (group) {
    const match = /^G(\d+)$/i.exec(group);
    if (!match) throw new RangeError(`组编号不合法：${group}，应形如 G1`);
    const index = Number(match[1]) - 1;
    const found = entries.find((entry) => entry.index === index);
    if (!found) throw new RangeError(`组不存在：${group}`);
    return [found];
  }

  const imageId = filter.image_id?.trim();
  if (imageId) {
    const found = entries.filter((entry) => entry.group.items.some((item) => item.id === imageId));
    if (found.length === 0) throw new RangeError(`image 不存在：${imageId}`);
    return found;
  }

  const search = filter.search?.trim();
  if (search) {
    const keyword = search.toLowerCase();
    const sectorImageIds = new Set(
      (filter.sectors ?? [])
        .filter((sector) => decodeHtmlEntities(sector.name).toLowerCase().includes(keyword))
        .flatMap((sector) => sector.images),
    );
    return entries.filter((entry) =>
      entry.group.items.some(
        (item) => searchableText(item).includes(keyword) || sectorImageIds.has(item.id),
      ),
    );
  }

  return entries;
}

/** 文本搜索覆盖 image 名称、卡片内容，以及命中的 project_sector 包含的全部 images。 */
function searchableText(item: ImageSummary): string {
  const texts = [decodeHtmlEntities(item.name)];

  const data = parseJsonObject(item.layout_data);
  if (data) {
    // 文字卡片匹配文字内容；链接卡片匹配 URL / 标题 / 描述。
    const keys =
      item.type === 'card'
        ? (['content', 'text', 'title', 'desc'] as const)
        : (['url', 'title', 'desc'] as const);
    for (const key of keys) {
      const value = data[key];
      if (typeof value === 'string') texts.push(decodeHtmlEntities(value));
    }
  }

  return texts
    .filter((text) => text.trim().length > 0)
    .map((text) => text.toLowerCase())
    .join('\n');
}

/**
 * 总看板锚点 `ext_data`（JSON 字符串）。契约只记录了已观察到的字段，这里只校验工具实际消费的部分：
 * `image_id`、`position.x/y` 必有；`user` 是创建锚点的用户，兼容字符串或带显示名的对象。
 */
const anchorExtDataSchema = z.object({
  image_id: z.string().trim().min(1),
  position: z.object({ x: z.number(), y: z.number() }),
  user: z
    .union([
      z.string(),
      z.object({
        name: z.string().optional(),
        nickname: z.string().optional(),
        username: z.string().optional(),
        user_name: z.string().optional(),
      }),
    ])
    .optional()
    .transform((user) => {
      if (user === undefined) return undefined;
      if (typeof user === 'string') return user.trim() || undefined;
      return [user.nickname, user.name, user.username, user.user_name]
        .map((value) => value?.trim())
        .find(Boolean);
    }),
});

type AnchorExtData = z.output<typeof anchorExtDataSchema>;

function parseAnchorExtData(raw: string): AnchorExtData | undefined {
  const parsed = anchorExtDataSchema.safeParse(parseJsonObject(raw));
  return parsed.success ? parsed.data : undefined;
}

/** 契约里的扩展字段（layout_data、ext_data）是 JSON 字符串；损坏时不阻断总看板。 */
function parseJsonObject(raw: string): Record<string, unknown> | undefined {
  if (!raw.trim()) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function filterLinks(
  links: readonly BoardMapLinkInput[],
  selectedImageIds: ReadonlySet<string>,
): BoardMapLink[] {
  return links
    .filter((link) => selectedImageIds.has(link.parent) || selectedImageIds.has(link.son))
    .map((link) => ({ id: link.id, from: link.parent, to: link.son }));
}

function buildComments(
  source: BoardMapCommentSource,
  selectedImages: readonly ImageSummary[],
  currentUserId: string,
  userNames: ReadonlyMap<string, string> | undefined,
): BoardMapComment[] {
  const selectedById = new Map(selectedImages.map((item) => [item.id, item]));
  const commentsByAnchor = groupCommentsByAnchor(source.comments);
  const result: BoardMapComment[] = [];

  for (const anchor of source.anchors) {
    if (anchor.resource_type !== 3) continue;

    const ext = parseAnchorExtData(anchor.ext_data);
    if (!ext) continue;

    const imageId = ext.image_id;
    // 画板删除后锚点不会自动清理，评论接口仍会返回这些残留锚点；只输出当前看板上的画板评论。
    if (!selectedById.has(imageId)) continue;

    const { x, y } = ext.position;

    const anchorComments = commentsByAnchor.get(anchor.anchor_id);
    if (!anchorComments) continue;

    for (const root of buildCommentTree(anchorComments)) {
      result.push({
        id: root.comment.comment_id,
        imageId,
        x: Math.round(x),
        y: Math.round(y),
        name: authorName(root.comment, ext.user, userNames),
        content: normalizeBoardCommentText(root.comment.comment_text),
        date: isoTime(root.comment.create_time),
        from_self: root.comment.create_by === currentUserId,
        ...(root.replies.length > 0
          ? { replies: root.replies.map((node) => toBoardReply(node, currentUserId, userNames)) }
          : {}),
      });
    }
  }

  return result;
}

function groupCommentsByAnchor(comments: readonly CommentItem[]): Map<string, CommentItem[]> {
  const byAnchor = new Map<string, CommentItem[]>();
  for (const comment of comments) {
    const list = byAnchor.get(comment.anchor_id);
    if (list) list.push(comment);
    else byAnchor.set(comment.anchor_id, [comment]);
  }
  return byAnchor;
}

interface CommentNode {
  comment: CommentItem;
  replies: CommentNode[];
}

/** 评论接口把根评论和回复混排，回复通过 parent_id 指向父评论。 */
function buildCommentTree(comments: readonly CommentItem[]): CommentNode[] {
  const nodes = new Map<string, CommentNode>();
  for (const comment of comments) nodes.set(comment.comment_id, { comment, replies: [] });

  const roots: CommentNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.comment.parent_id ? nodes.get(node.comment.parent_id) : undefined;
    if (parent) parent.replies.push(node);
    else roots.push(node);
  }
  return roots;
}

function toBoardReply(
  node: CommentNode,
  currentUserId: string,
  userNames: ReadonlyMap<string, string> | undefined,
): BoardMapReply {
  return {
    id: node.comment.comment_id,
    name: authorName(node.comment, undefined, userNames),
    content: normalizeBoardCommentText(node.comment.comment_text),
    date: isoTime(node.comment.create_time),
    from_self: node.comment.create_by === currentUserId,
    ...(node.replies.length > 0
      ? {
          replies: node.replies.map((child) => toBoardReply(child, currentUserId, userNames)),
        }
      : {}),
  };
}

/** 评论作者显示名：优先项目成员表（id → 团队昵称优先的显示名），其次锚点 ext_data 里的 user，匿名时为空字符串。 */
function authorName(
  comment: CommentItem,
  anchorUserName: string | undefined,
  userNames: ReadonlyMap<string, string> | undefined,
): string {
  return userNames?.get(comment.create_by) ?? anchorUserName ?? '';
}

function isoTime(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toISOString();
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

function groupBounds(group: GroupedImages): BoardMapBounds {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const item of group.items) {
    minX = Math.min(minX, item.position_x);
    minY = Math.min(minY, item.position_y);
    maxX = Math.max(maxX, item.position_x + item.width);
    maxY = Math.max(maxY, item.position_y + item.height);
  }

  return { minX, minY, maxX, maxY };
}

function maxImageDiagonal(group: GroupedImages): number {
  return Math.max(...group.items.map((item) => Math.hypot(item.width, item.height)), 0);
}

/** 两个包围盒的 Manhattan 距离；投影重叠时对应分量是负数。 */
function manhattanDistance(a: BoardMapBounds, b: BoardMapBounds): number {
  const gapX = Math.max(a.minX - b.maxX, b.minX - a.maxX);
  const gapY = Math.max(a.minY - b.maxY, b.minY - a.maxY);
  return gapX + gapY;
}

function direction(from: BoardMapBounds, to: BoardMapBounds): Direction {
  const dx = center(to.minX, to.maxX) - center(from.minX, from.maxX);
  const dy = center(to.minY, to.maxY) - center(from.minY, from.maxY);
  if (dx === 0 && dy === 0) return 'top';

  const angle = Math.atan2(dy, dx) * (180 / Math.PI);
  const normalized = (angle + 360) % 360;
  const sector = Math.round(normalized / 45) % 8;
  return DIRECTIONS[sector]!;
}

function center(min: number, max: number): number {
  return (min + max) / 2;
}

function nearbyGroups(
  allGroups: readonly GroupedImages[],
  labels: readonly string[],
  currentIndex: number,
  selectedIndexes: ReadonlySet<number>,
): BoardMapNearbyGroup[] {
  const current = allGroups[currentIndex]!;
  const currentBounds = groupBounds(current);
  const threshold = maxImageDiagonal(current) * 2;
  const result: BoardMapNearbyGroup[] = [];

  for (const [index, group] of allGroups.entries()) {
    if (index === currentIndex) continue;

    const bounds = groupBounds(group);
    const distance = manhattanDistance(currentBounds, bounds);
    if (distance > threshold) continue;

    result.push({
      label: labels[index]!,
      direction: direction(currentBounds, bounds),
      distance,
      // 已被筛选返回的邻组不再重复展开 images。
      ...(selectedIndexes.has(index)
        ? {}
        : { images: group.items.map((item) => decodeHtmlEntities(item.name)) }),
    });
  }

  result.sort((a, b) => a.distance - b.distance || a.label.localeCompare(b.label));
  return result.map((nearby) => ({ ...nearby, distance: Math.round(nearby.distance) }));
}

function formatMarkdown(
  groups: readonly BoardMapGroup[],
  links: readonly BoardMapLink[],
  comments: readonly BoardMapComment[],
): string {
  const lines: string[] = ['# 分组'];

  if (groups.length === 0) {
    lines.push('', '没有匹配的组。');
  }

  for (const group of groups) {
    lines.push('', `## ${group.label}`, '', '### 行', '');

    for (const row of group.rows) lines.push(row, '');

    if (group.nearby.length > 0) {
      lines.push('### 附近', '');
      for (const [index, nearby] of group.nearby.entries()) {
        lines.push(
          `${index + 1}. ${JSON.stringify({
            name: nearby.label,
            direction: nearby.direction,
            distance: nearby.distance,
            ...(nearby.images ? { images: nearby.images } : {}),
          })}`,
        );
      }
      lines.push('');
    }
  }

  if (links.length > 0) {
    lines.push('## Links', '');
    for (const link of links) {
      lines.push(`- from: ${link.from} to: ${link.to}`);
    }
    lines.push('');
  }

  if (comments.length > 0) {
    lines.push('## Comment:', '');
    const commentsByImage = new Map<string, BoardMapComment[]>();
    for (const comment of comments) {
      const list = commentsByImage.get(comment.imageId);
      if (list) list.push(comment);
      else commentsByImage.set(comment.imageId, [comment]);
    }

    for (const [imageId, imageComments] of commentsByImage) {
      lines.push(`image: ${imageId}`, '');
      for (const comment of imageComments) {
        lines.push(
          `- ${JSON.stringify({
            id: comment.id,
            name: comment.name,
            content: comment.content,
            date: comment.date,
            from_self: comment.from_self,
            x: comment.x,
            y: comment.y,
            ...(comment.replies ? { replies: comment.replies } : {}),
          })}`,
        );
      }
      lines.push('');
    }
  }

  return lines.join('\n').trim();
}

function formatRows(group: GroupedImages): string[] {
  return group.grid.map((columns, rowIndex) => {
    const cells = columns.map((images, columnIndex) => {
      const ordinal = columnIndex + 1;
      if (images.length === 0) return `${ordinal}. empty`;
      if (images.length === 1) return `${ordinal}. ${JSON.stringify(rowItem(images[0]!))}`;
      // 完全重叠是罕见情况：同一格里的多个节点输出为一个数组。
      return `${ordinal}. ${JSON.stringify(images.map(rowItem))}`;
    });

    return [`Row ${rowIndex}:`, '', ...cells].join('\n');
  });
}

function rowItem(item: ImageSummary) {
  const type = cardType(item);
  const data = type === 'link' ? parseJsonObject(item.layout_data) : undefined;
  const url = text(data?.url);
  const desc = text(data?.desc);

  return {
    name: decodeHtmlEntities(item.name),
    ...(type ? { type } : {}),
    id: item.id,
    x: Math.round(item.position_x),
    y: Math.round(item.position_y),
    width: item.width,
    height: item.height,
    ...(supportsCodegen(item) ? { codegen: true } : {}),
    ...(url ? { url: decodeHtmlEntities(url) } : {}),
    ...(desc ? { desc: decodeHtmlEntities(desc) } : {}),
  };
}

function cardType(item: ImageSummary): 'link' | 'text' | undefined {
  if (item.sub_type === 'card_link') return 'link';
  if (item.type === 'card') return 'text';
  return undefined;
}
