import type { CommentAnchor, EnvelopeOfMultiInfo, ImageSummary } from '../../api';

/** 看板资源类型。 */
export type BoardItemKind = 'design' | 'text-card' | 'link-card';

export interface BoardCardExtra {
  backgroundColor?: string;
  title?: string;
  description?: string;
  url?: string;
  icon?: string;
}

/** 看板资源。 */
export interface BoardItem {
  id: string;
  name: string;
  kind: BoardItemKind;
  x: number;
  y: number;
  w: number;
  h: number;
  url: string;
  latestVersion: string;
  card?: BoardCardExtra;
}

/** 行划分结果；行内按 x 排序，行间按 y 排序。 */
export interface BoardRow {
  y: number;
  items: BoardItem[];
}

/** 未包含行结果的分组。 */
export interface BoardGroup {
  id?: string;
  label: string;
  bounds: BoardBounds;
  items: BoardItem[];
}

/** 包含行划分结果的分组。 */
export interface BoardGroupWithRows extends BoardGroup {
  rows: BoardRow[];
}

export interface BoardBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 带方向和可选说明的连线。 */
export interface BoardLink {
  id: string;
  from: string;
  to: string;
  label?: string;
}

export type BoardCommentKind = 'image' | 'loose';

export interface BoardComment {
  id: string;
  kind: BoardCommentKind;
  text: string;
  imageId?: string;
  versionId?: string;
  x: number;
  y: number;
  createBy: string;
  createTime: number;
}

/** 未标准化的原始成员组容器。 */
export interface BoardGrouping {
  groups: BoardGroup[];
}

/** 分组后再做行划分的统一下游模型。 */
export interface BoardLayout {
  groups: BoardGroupWithRows[];
}

/** 未标准化的原始成员组。 */
export interface RawBoardGroup {
  id?: string;
  label?: string;
  images: ImageSummary[];
}

/** 分组策略共同返回的原始成员组容器。 */
export interface RawBoardGrouping {
  groups: RawBoardGroup[];
}

/** 把 images 数组转换成统一模型。 */
export function toBoardItems(images: ImageSummary[]): BoardItem[] {
  const seenIds = new Set<string>();

  return images.map((image) => {
    assertNonEmptyString(image.id, 'image.id');
    assertNonEmptyString(image.name, 'image.name');
    assertNonEmptyString(image.type, 'image.type');
    assertString(image.sub_type, 'image.sub_type');
    assertString(image.url, 'image.url');
    assertNonEmptyString(image.latest_version, 'image.latest_version');
    assertString(image.layout_data, 'image.layout_data');
    assertGeometry(image);

    if (seenIds.has(image.id)) {
      throw new RangeError(`image.id 重复：${image.id}`);
    }
    seenIds.add(image.id);

    return {
      id: image.id,
      name: decodeName(image.name),
      kind: boardItemKind(image),
      x: image.position_x,
      y: image.position_y,
      w: image.width,
      h: image.height,
      url: image.url,
      latestVersion: image.latest_version,
      card: parseCardExtra(image),
    };
  });
}

export function boardItemKind(image: ImageSummary): BoardItemKind {
  if (image.type === 'image') {
    if (image.sub_type === '') return 'design';
    if (image.sub_type === 'card_link') return 'link-card';
    throw new RangeError(`不支持的 image.sub_type：${image.sub_type}`);
  }

  if (image.type === 'set' || image.type === 'setChild') {
    if (image.sub_type === '') return 'design';
    throw new RangeError(`不支持的 ${image.type}.sub_type：${image.sub_type}`);
  }

  if (image.type === 'card') {
    if (image.sub_type === '') return 'text-card';
    throw new RangeError(`不支持的 card.sub_type：${image.sub_type}`);
  }

  throw new RangeError(`不支持的 image.type：${image.type}`);
}

function parseCardExtra(image: ImageSummary): BoardCardExtra | undefined {
  const kind = boardItemKind(image);
  if (kind === 'design') return undefined;

  const data = parseJsonObject(image.layout_data, `${image.id}.layout_data`);

  if (kind === 'text-card') {
    return {
      backgroundColor: optionalString(data.bgcolor, `${image.id}.layout_data.bgcolor`),
    };
  }

  return {
    url: requireString(data.url, `${image.id}.layout_data.url`),
    title: requireString(data.title, `${image.id}.layout_data.title`),
    description: optionalString(data.desc, `${image.id}.layout_data.desc`),
    icon: optionalString(data.icon, `${image.id}.layout_data.icon`),
  };
}

function assertGeometry(image: ImageSummary): void {
  for (const [field, value] of [
    ['position_x', image.position_x],
    ['position_y', image.position_y],
    ['width', image.width],
    ['height', image.height],
  ] as const) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError(`image.${field} 必须是有限数字`);
    }
  }

  if (image.width <= 0 || image.height <= 0) {
    throw new RangeError('image.width 和 image.height 必须大于 0');
  }
}

/** 解析评论锚点 ext_data。 */
export function toBoardComments(
  anchors: readonly CommentAnchor[],
  items: BoardItem[],
): BoardComment[] {
  const imageById = new Map(items.map((item) => [item.id, item]));

  return anchors.flatMap((anchor): BoardComment[] => {
    const ext = parseJsonObject(anchor.ext_data, `comment anchor ${anchor.anchor_id}.ext_data`);
    const field = `comment anchor ${anchor.anchor_id}.ext_data`;

    if (anchor.resource_type === 7) {
      const text = requireString(ext.content_text, `${field}.content_text`);
      const position = positionOf(ext, `${field}.position`);
      return [
        {
          id: anchor.anchor_id,
          kind: 'loose',
          text,
          ...position,
          createBy: anchor.create_by,
          createTime: anchor.create_time,
        },
      ];
    }

    if (anchor.resource_type === 3) {
      const imageId = requireNonEmptyString(ext.image_id, `${field}.image_id`);
      const versionId = requireNonEmptyString(ext.version_id, `${field}.version_id`);
      const text = requireString(ext.content_text, `${field}.content_text`);
      const position = positionOf(ext, `${field}.position`);
      const image = imageById.get(imageId);
      if (!image) {
        throw new RangeError(`评论锚点 ${anchor.anchor_id} 引用了不存在的 image：${imageId}`);
      }

      return [
        {
          id: anchor.anchor_id,
          kind: 'image',
          text,
          imageId,
          versionId,
          ...position,
          createBy: anchor.create_by,
          createTime: anchor.create_time,
        },
      ];
    }

    throw new RangeError(`不支持的 comment anchor.resource_type：${anchor.resource_type}`);
  });
}

/** 连线去重后只保留 id、两端和中立说明。 */
export function toBoardLinks(
  links: NonNullable<NonNullable<EnvelopeOfMultiInfo['result']>['links']>,
): BoardLink[] {
  const seenIds = new Set<string>();

  return links.map((link) => {
    assertNonEmptyString(link.id, 'link.id');
    assertNonEmptyString(link.parent, 'link.parent');
    assertNonEmptyString(link.son, 'link.son');
    assertString(link.explain, 'link.explain');

    if (seenIds.has(link.id)) {
      throw new RangeError(`link.id 重复：${link.id}`);
    }
    seenIds.add(link.id);

    return {
      id: link.id,
      from: link.parent,
      to: link.son,
      label: linkLabel(link.explain),
    };
  });
}

function linkLabel(explain: string): string | undefined {
  const text = nonEmpty(explain);
  if (text === undefined) return undefined;

  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      const value = (parsed as Record<string, unknown>).value;
      if (typeof value === 'string' && value.trim().length > 0) return value;
    }
  } catch {
    // explain 可能是普通文本；解析失败时按原文展示。
  }

  return text;
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new TypeError(`${field} 必须是 string`);
  }
  return value;
}

function requireNonEmptyString(value: unknown, field: string): string {
  const text = requireString(value, field);
  if (text.trim().length === 0) {
    throw new RangeError(`${field} 不能为空`);
  }
  return text;
}

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  return requireString(value, field);
}

function assertNonEmptyString(value: unknown, field: string): void {
  requireNonEmptyString(value, field);
}

function assertString(value: unknown, field: string): void {
  requireString(value, field);
}

function positionOf(ext: Record<string, unknown>, field: string): { x: number; y: number } {
  const position = ext.position;
  if (typeof position !== 'object' || position === null || Array.isArray(position)) {
    throw new TypeError(`${field} 必须是对象`);
  }

  const { x, y } = position as Record<string, unknown>;
  if (
    typeof x !== 'number' ||
    !Number.isFinite(x) ||
    typeof y !== 'number' ||
    !Number.isFinite(y)
  ) {
    throw new TypeError(`${field}.x 和 ${field}.y 必须是有限数字`);
  }

  return { x, y };
}

function parseJsonObject(text: string, field: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text);
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError(`${field} 必须是 JSON 对象`);
  }
  return value as Record<string, unknown>;
}

function nonEmpty(value: string): string | undefined {
  return value.trim() ? value : undefined;
}

// 解码名称中的 HTML 实体。
export function decodeName(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => char(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => char(Number.parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function char(value: number): string {
  return String.fromCodePoint(value);
}
