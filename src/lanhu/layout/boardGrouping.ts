import type { ImageSummary } from '../../api';
import { listProjectSectors } from '../../api';
import { unwrap } from '../../utils/request-result-helpers';
import {
  type BoardBounds,
  type BoardGroup,
  type BoardGrouping,
  type BoardItem,
  decodeName,
  type RawBoardGroup,
  type RawBoardGrouping,
} from './boardModel';

/** 只声明总看板实际需要的分组接口字段。 */
export interface ProjectSector {
  id: string;
  parent_id?: string | null;
  name: string;
  order?: number;
  images: string[];
}

export interface VisualGroupOptions {
  gap?: number;
}

export interface BoardGroupingOptions extends VisualGroupOptions {
  grouping?: 'sector' | 'visual';
}

interface Edge {
  a: number;
  b: number;
  weight: number;
}

const DEFAULT_GAP = 100;
const MIN_GAP = 24;
const MAX_GAP = 240;

/** 按 project_sectors 成员关系返回原始分组。 */
export async function groupByProjectSectors(
  project_id: string,
  images: ImageSummary[],
): Promise<RawBoardGrouping> {
  const sectors = unwrap(await listProjectSectors({ query: { project_id } })).data.sectors;
  return groupSectorImages(images, sectors);
}

function groupSectorImages(
  images: ImageSummary[],
  sectors: readonly ProjectSector[],
): RawBoardGrouping {
  const imageById = new Map(images.map((image) => [image.id, image]));
  const assigned = new Set<string>();
  const groups: RawBoardGroup[] = [];

  for (const sector of sectors) {
    if (sector.images.length === 0) {
      throw new RangeError(`分组 ${sector.id} 没有包含任何 image`);
    }

    const sectorImageIds = new Set<string>();
    const members = sector.images.map((id) => {
      const image = imageById.get(id);
      if (!image) {
        throw new RangeError(`分组 ${sector.id} 引用了不存在的 image：${id}`);
      }
      if (sectorImageIds.has(id)) {
        throw new RangeError(`分组 ${sector.id} 重复引用 image：${id}`);
      }
      sectorImageIds.add(id);
      assigned.add(id);
      return image;
    });
    groups.push({ id: sector.id, label: sector.name, images: members });
  }

  const ungroupedImages = images.filter((image) => !assigned.has(image.id));
  if (ungroupedImages.length > 0) {
    groups.push({ label: '未分组', images: ungroupedImages });
  }

  return { groups };
}

/** 视觉自动分支：只按 gap 决定原始 images 的成员关系；不负责行划分。 */
export function groupVisually(
  images: ImageSummary[],
  options: VisualGroupOptions = {},
): RawBoardGrouping {
  if (images.length === 0) return { groups: [] };

  const gap = options.gap ?? estimateGap(images);
  const edges = buildMst(images);
  const groupIndexes = unionClusters(images.length, edges, gap);

  return {
    groups: groupIndexes.map((members) => ({
      images: members.map((member) => images[member]!),
    })),
  };
}

/** 供调用方选择分组策略；两条分支都只返回原始 images 组。 */
export async function groupBoardImages(
  project_id: string,
  images: ImageSummary[],
  options: BoardGroupingOptions = {},
): Promise<RawBoardGrouping> {
  return options.grouping === 'visual'
    ? groupVisually(images, options)
    : groupByProjectSectors(project_id, images);
}

/**
 * 统一标准化：把策略产出的原始 images 组转换成 BoardGroup。
 * items、bounds、label 和阅读排序都在这里收敛。
 */
export function normalizeBoardGroups(
  groups: RawBoardGrouping,
  itemById: ReadonlyMap<string, BoardItem>,
): BoardGrouping {
  const tolerance = compareTolerance(DEFAULT_GAP);
  const normalized = groups.groups
    .map((group) => {
      if (group.images.length === 0) {
        throw new RangeError('原始分组不能为空');
      }
      const items = group.images.map((image) => {
        const item = itemById.get(image.id);
        if (!item) {
          throw new RangeError(`原始分组引用了不存在的 image：${image.id}`);
        }
        return item;
      });

      const label = group.label === undefined ? undefined : decodeName(group.label);
      return makeGroup(items, { id: group.id, label });
    })
    .sort((a, b) => compare(a.bounds, b.bounds, tolerance));

  return { groups: normalized };
}

function makeGroup(
  items: BoardItem[],
  meta: Partial<Pick<BoardGroup, 'id' | 'label'>> = {},
): BoardGroup {
  return {
    id: meta.id,
    label: meta.label ?? labelOf(items),
    bounds: boundsOf(items),
    items,
  };
}

function estimateGap(images: ImageSummary[]): number {
  const sides = images.map((image) => Math.min(image.width, image.height)).sort((a, b) => a - b);
  const median = sides[Math.floor(sides.length / 2)]!;
  return Math.max(MIN_GAP, Math.min(MAX_GAP, Math.round(median * 0.45)));
}

/* 单链接聚类：MST 边权为矩形之间的最短空白距离。 */
function buildMst(images: ImageSummary[]): Edge[] {
  const count = images.length;
  const used = new Array<boolean>(count).fill(false);
  const best = new Array<number>(count).fill(Number.POSITIVE_INFINITY);
  const from = new Array<number>(count).fill(-1);
  const edges: Edge[] = [];
  best[0] = 0;

  for (let step = 0; step < count; step += 1) {
    let index = -1;
    let weight = Number.POSITIVE_INFINITY;
    for (let i = 0; i < count; i += 1) {
      if (!used[i] && best[i]! < weight) {
        index = i;
        weight = best[i]!;
      }
    }
    if (index < 0) break;

    used[index] = true;
    if (from[index]! >= 0) edges.push({ a: from[index]!, b: index, weight: best[index]! });

    for (let i = 0; i < count; i += 1) {
      if (used[i]) continue;
      const next = gapBetween(images[index]!, images[i]!);
      if (next < best[i]!) {
        best[i] = next;
        from[i] = index;
      }
    }
  }

  return edges;
}

function unionClusters(count: number, edges: Edge[], threshold: number): number[][] {
  const parent = Array.from({ length: count }, (_, index) => index);
  const find = (value: number): number => {
    let root = value;
    while (parent[root] !== root) root = parent[root]!;
    return root;
  };

  for (const edge of edges) {
    if (edge.weight > threshold) continue;
    const a = find(edge.a);
    const b = find(edge.b);
    if (a !== b) parent[b] = a;
  }

  const groups = new Map<number, number[]>();
  for (let i = 0; i < count; i += 1) {
    const root = find(i);
    const group = groups.get(root);
    if (group) group.push(i);
    else groups.set(root, [i]);
  }
  return [...groups.values()];
}

function gapBetween(a: ImageSummary, b: ImageSummary): number {
  const dx = Math.max(
    0,
    Math.max(a.position_x, b.position_x) - Math.min(a.position_x + a.width, b.position_x + b.width),
  );
  const dy = Math.max(
    0,
    Math.max(a.position_y, b.position_y) -
      Math.min(a.position_y + a.height, b.position_y + b.height),
  );
  return Math.hypot(dx, dy);
}

function boundsOf(items: BoardItem[]): BoardBounds {
  const first = items[0];
  if (!first) return { x: 0, y: 0, w: 0, h: 0 };

  let x = first.x;
  let y = first.y;
  let right = first.x + first.w;
  let bottom = first.y + first.h;
  for (const item of items.slice(1)) {
    x = Math.min(x, item.x);
    y = Math.min(y, item.y);
    right = Math.max(right, item.x + item.w);
    bottom = Math.max(bottom, item.y + item.h);
  }
  return { x, y, w: right - x, h: bottom - y };
}

function compareTolerance(gap: number): number {
  return Math.max(8, Math.min(24, Math.round(gap * 0.15)));
}

function compare(a: BoardBounds, b: BoardBounds, tolerance: number): number {
  if (Math.abs(a.y - b.y) > tolerance) return a.y - b.y;
  if (Math.abs(a.x - b.x) > tolerance) return a.x - b.x;
  return a.y - b.y || a.x - b.x;
}

function labelOf(items: BoardItem[]): string {
  const ordered = [...items].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
  const names = ordered.map((item) => displayName(item).trim()).filter(Boolean);
  if (names.length === 0) return '未命名';
  if (names.length === 1) return truncate(cleanName(names[0]!), 30);

  const cleaned = names.map(cleanName);
  let prefix = cleaned[0]!;
  for (const name of cleaned.slice(1)) {
    while (prefix && !name.startsWith(prefix)) prefix = prefix.slice(0, -1);
  }
  prefix = prefix.replace(/[\s\-_/·:：]+$/g, '').trim();
  if (prefix.length >= 2 && !/^[\d\s\-_.]+$/.test(prefix)) return truncate(prefix, 30);

  const heads = cleaned
    .map((name) => name.match(/^(.{2,}?)[\s\-_/·:：]/)?.[1]?.trim())
    .filter((head): head is string => Boolean(head) && !/^[\d\s\-_.]+$/.test(head!));
  const counts = new Map<string, number>();
  for (const head of heads) counts.set(head, (counts.get(head) ?? 0) + 1);
  const majority = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (majority && majority[1] >= Math.ceil(cleaned.length * 0.7)) return truncate(majority[0], 30);

  return truncate(`${cleaned[0]} 等`, 30);
}

function displayName(item: BoardItem): string {
  return item.card?.title ?? item.name;
}

function cleanName(name: string): string {
  return name.replace(/\s*(?:副本|备份)(?:\s*\d+)?\s*$/g, '').trim() || name.trim();
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
