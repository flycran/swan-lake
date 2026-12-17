import type { ImageSummary } from '../../../api';

export type GroupAlgorithm = (items: readonly ImageSummary[]) => ImageSummary[][];

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** 双击新建的占位节点尺寸（设计稿坐标） */
export const NEW_ITEM_WIDTH = 180;
export const NEW_ITEM_HEIGHT = 120;

/**
 * 在鼠标位置居中新建节点；id 只要求当次输入内唯一，
 * 因此不引入随机 ID，方便用固定数据复现分组结果。
 */
export function createItemAt(items: readonly ImageSummary[], center: Point): ImageSummary {
  const usedIds = new Set(items.map((item) => item.id));
  const numbers = items.flatMap((item) => {
    const match = /^node-(\d+)$/.exec(item.id);
    return match ? [Number(match[1])] : [];
  });
  let suffix = Math.max(0, ...numbers) + 1;
  while (usedIds.has(`node-${suffix}`)) suffix += 1;

  return {
    id: `node-${suffix}`,
    name: `节点 ${suffix}`,
    position_x: center.x - NEW_ITEM_WIDTH / 2,
    position_y: center.y - NEW_ITEM_HEIGHT / 2,
    width: NEW_ITEM_WIDTH,
    height: NEW_ITEM_HEIGHT,
    url: '',
    type: '',
    sub_type: '',
    latest_version: '',
    layout_data: '',
  };
}

/** 组框相对组内画板包围盒向外扩的留白（设计稿坐标） */
export const GROUP_PADDING = 12;

/** 画板组包围盒；空组返回 null。 */
export function groupBounds(
  group: readonly ImageSummary[],
  padding = GROUP_PADDING,
): Bounds | null {
  if (group.length === 0) return null;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const item of group) {
    minX = Math.min(minX, item.position_x);
    minY = Math.min(minY, item.position_y);
    maxX = Math.max(maxX, item.position_x + item.width);
    maxY = Math.max(maxY, item.position_y + item.height);
  }

  return {
    x: minX - padding,
    y: minY - padding,
    width: maxX - minX + padding * 2,
    height: maxY - minY + padding * 2,
  };
}

/** 全部画板的包围盒；空列表返回 null。 */
export function allBounds(items: readonly ImageSummary[]): Bounds | null {
  return groupBounds(items, 0);
}

export interface GroupPalette {
  hue: number;
  fill: string;
  fillSelected: string;
  stroke: string;
  strokeSelected: string;
  labelBg: string;
  chip: string;
}

/**
 * 稳定的组配色：黄金角散列，同一组号在任何数据/缩放/选择状态下颜色不变。
 * 色相从蓝青色开始，避免和常见的红/绿色语义冲突。
 */
export function groupPalette(index: number): GroupPalette {
  const hue = (index * 137.508 + 205) % 360;
  const h = hue.toFixed(1);
  return {
    hue,
    fill: `hsla(${h}, 72%, 52%, 0.07)`,
    fillSelected: `hsla(${h}, 80%, 52%, 0.15)`,
    stroke: `hsla(${h}, 66%, 42%, 0.78)`,
    strokeSelected: `hsl(${h} 76% 38%)`,
    labelBg: `hsl(${h} 64% 40%)`,
    chip: `hsl(${h} 70% 45%)`,
  };
}

/** 缩放比例 → 可读百分比。 */
export function formatZoom(scale: number): string {
  const percent = scale * 100;
  if (percent >= 10) return `${Math.round(percent)}%`;
  if (percent >= 1) return `${percent.toFixed(1)}%`;
  return `${percent.toFixed(2)}%`;
}
