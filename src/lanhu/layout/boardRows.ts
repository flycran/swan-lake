import type { BoardGrouping, BoardItem, BoardLayout, BoardRow } from './boardModel';

export interface BoardRowsOptions {
  /** 同一行的边界容差；不传时按所有资源尺寸估算。 */
  tolerance?: number;
}

/**
 * 行划分是分组后的统一下游步骤；不管分组来自 project_sectors 还是视觉聚类，
 * 都只需要传入同一个 BoardGrouping。结果只有 groups 和每个 group 内的 rows。
 */
export function partitionBoardRows(
  grouping: BoardGrouping,
  options: BoardRowsOptions = {},
): BoardLayout {
  if (grouping.groups.length === 0) return { groups: [] };

  for (const group of grouping.groups) {
    if (group.items.length === 0) {
      throw new RangeError(`分组 ${group.label} 没有包含任何 item`);
    }
  }

  const tolerance =
    options.tolerance ?? estimateTolerance(grouping.groups.flatMap((group) => group.items));

  const groups = grouping.groups.map((group) => ({
    ...group,
    rows: rowsOf(group.items, tolerance),
  }));

  return { groups };
}

function estimateTolerance(items: BoardItem[]): number {
  const sides = items.map((item) => Math.min(item.w, item.h)).sort((a, b) => a - b);
  const median = sides[Math.floor(sides.length / 2)]!;
  return Math.max(4, Math.min(12, Math.round(median * 0.1)));
}

// 行内按 x 排序；行间按 y 排序。
function rowsOf(items: BoardItem[], tolerance: number): BoardRow[] {
  const sorted = [...items].sort((a, b) => a.y! - b.y! || a.x! - b.x! || a.id.localeCompare(b.id));
  const rows: Array<{ y: number; maxY: number; items: BoardItem[] }> = [];

  for (const item of sorted) {
    const last = rows[rows.length - 1];
    if (last && item.y <= last.maxY + tolerance) {
      last.items.push(item);
      last.maxY = Math.max(last.maxY, item.y + item.h);
    } else {
      rows.push({ y: item.y, maxY: item.y + item.h, items: [item] });
    }
  }

  return rows.map((row) => ({
    y: row.y,
    items: row.items.sort((a, b) => a.x - b.x || a.id.localeCompare(b.id)),
  }));
}
