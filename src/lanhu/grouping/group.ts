import type { ImageSummary } from '../../api';

/** 一组节点的空间布局；grid 是行 -> 列 -> 同一格内的节点。 */
export interface GroupedImages {
  /** 去掉空格子后的节点列表，便于直接消费。 */
  items: ImageSummary[];
  /**
   * 行 -> 列 -> 同一网格格子里面的节点。
   * 空格子用空数组表示；完全重叠的节点会落在同一个格子里。
   */
  grid: ImageSummary[][][];
}

interface WrappedItem {
  item: ImageSummary;
  index: number;
}

interface Row {
  id: number;
  y: number;
  anchorWidth: number;
  items: WrappedItem[];
}

interface Col {
  id: number;
  x: number;
  anchorHeight: number;
  items: WrappedItem[];
}

class DSU {
  parent: number[];
  rank: number[];

  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.rank = new Array(n).fill(0);
  }

  find(x: number): number {
    if (this.parent[x] !== x) {
      this.parent[x] = this.find(this.parent[x]);
    }
    return this.parent[x];
  }

  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;

    if (this.rank[ra] < this.rank[rb]) {
      this.parent[ra] = rb;
    } else if (this.rank[ra] > this.rank[rb]) {
      this.parent[rb] = ra;
    } else {
      this.parent[rb] = ra;
      this.rank[ra]++;
    }
  }
}

export function groupItemsByGrid(
  items: readonly ImageSummary[],
  options: { eps?: number } = {},
): GroupedImages[] {
  const eps = options.eps ?? 1e-6;
  if (items.length === 0) return [];

  const wrapped: WrappedItem[] = items.map((item, index) => ({
    item,
    index,
  }));

  /**
   * 构建行（仅用于连通性判断）：
   * - 同 y 或 y 差值在 eps 内
   * - 按 x 从左到右
   * - 水平空隙 gap <= 行首节点宽度
   */
  function buildRows(): Row[] {
    // 行按横向顺序扫描；y 容差内的节点不能因为 y 微差而破坏 x 顺序。
    const sorted = [...wrapped].sort((a, b) => {
      return a.item.position_x - b.item.position_x || a.item.position_y - b.item.position_y;
    });

    const rows: Row[] = [];

    for (const w of sorted) {
      let target: Row | undefined;

      for (const row of rows) {
        if (Math.abs(row.y - w.item.position_y) > eps) continue;

        const last = row.items.at(-1)?.item;
        if (!last) continue;

        if (w.item.position_x + eps < last.position_x) continue;

        const gap = w.item.position_x - (last.position_x + last.width);

        if (gap <= row.anchorWidth + eps) {
          const targetLast = target?.items.at(-1)?.item;
          if (!target || (targetLast && last.position_x > targetLast.position_x)) {
            target = row;
          }
        }
      }

      if (target) {
        target.items.push(w);
      } else {
        rows.push({
          id: rows.length,
          y: w.item.position_y,
          anchorWidth: w.item.width,
          items: [w],
        });
      }
    }

    return rows;
  }

  /**
   * 构建列（最终输出以此为主）：
   * - 同 x 或 x 差值在 eps 内
   * - 按 y 从上到下
   * - 垂直空隙 gap <= 上一个节点高度
   */
  // 列按纵向顺序扫描；x 容差内的节点不能因为 x 微差而破坏 y 顺序。
  function buildCols(): Col[] {
    const sorted = [...wrapped].sort((a, b) => {
      return a.item.position_y - b.item.position_y || a.item.position_x - b.item.position_x;
    });

    const cols: Col[] = [];

    for (const w of sorted) {
      let target: Col | undefined;

      for (const col of cols) {
        if (Math.abs(col.x - w.item.position_x) > eps) continue;

        const last = col.items.at(-1)?.item;
        if (!last) continue;

        if (w.item.position_y + eps < last.position_y) continue;

        const gap = w.item.position_y - (last.position_y + last.height);

        if (gap <= last.height + eps) {
          const targetLast = target?.items.at(-1)?.item;
          if (!target || (targetLast && last.position_y > targetLast.position_y)) {
            target = col;
          }
        }
      }

      if (target) {
        target.items.push(w);
      } else {
        cols.push({
          id: cols.length,
          x: w.item.position_x,
          anchorHeight: w.item.height,
          items: [w],
        });
      }
    }

    return cols;
  }

  const rows = buildRows();
  const cols = buildCols();

  const rowIdByIndex = new Array<number>(items.length).fill(-1);
  const colIdByIndex = new Array<number>(items.length).fill(-1);

  for (const row of rows) {
    for (const w of row.items) rowIdByIndex[w.index] = row.id;
  }
  for (const col of cols) {
    for (const w of col.items) colIdByIndex[w.index] = col.id;
  }

  // 列的全局排序（按 x 从左到右）
  const colOrder = new Map<number, number>();
  const sortedCols = [...cols].sort((a, b) => {
    const aMinY = a.items[0]?.item.position_y ?? 0;
    const bMinY = b.items[0]?.item.position_y ?? 0;
    return a.x - b.x || aMinY - bMinY || a.id - b.id;
  });
  sortedCols.forEach((col, index) => colOrder.set(col.id, index));

  // 通过行列连通，找出所有的组
  const dsu = new DSU(rows.length + cols.length);
  for (const w of wrapped) {
    const rowId = rowIdByIndex[w.index] ?? -1;
    const colId = colIdByIndex[w.index] ?? -1;
    dsu.union(rowId, rows.length + colId);
  }

  const groupMap = new Map<number, WrappedItem[]>();
  for (const w of wrapped) {
    const rowId = rowIdByIndex[w.index] ?? -1;
    const root = dsu.find(rowId);
    const groupItems = groupMap.get(root) ?? [];
    groupItems.push(w);
    groupMap.set(root, groupItems);
  }

  const groups = Array.from(groupMap.values());

  // 组间排序：按组内最左上节点排序，先 y 后 x
  groups.sort((a, b) => {
    let aMinY = Infinity,
      aMinX = Infinity;
    let bMinY = Infinity,
      bMinX = Infinity;

    for (const w of a) {
      if (w.item.position_y < aMinY || (w.item.position_y === aMinY && w.item.position_x < aMinX)) {
        aMinY = w.item.position_y;
        aMinX = w.item.position_x;
      }
    }
    for (const w of b) {
      if (w.item.position_y < bMinY || (w.item.position_y === bMinY && w.item.position_x < bMinX)) {
        bMinY = w.item.position_y;
        bMinX = w.item.position_x;
      }
    }
    return aMinY - bMinY || aMinX - bMinX;
  });

  const result: GroupedImages[] = [];

  for (const group of groups) {
    // 组内行按 y 从上到下排序，列沿用全局 x 从左到右的顺序。
    const groupRowIds = [...new Set(group.map((w) => rowIdByIndex[w.index] ?? -1))];
    const rowIndexById = new Map<number, number>();
    groupRowIds
      .map((id) => rows[id])
      .filter((row): row is Row => Boolean(row))
      .sort((a, b) => {
        const aMinY = Math.min(...a.items.map((w) => w.item.position_y));
        const bMinY = Math.min(...b.items.map((w) => w.item.position_y));
        const aMinX = Math.min(...a.items.map((w) => w.item.position_x));
        const bMinX = Math.min(...b.items.map((w) => w.item.position_x));
        return aMinY - bMinY || aMinX - bMinX;
      })
      .forEach((row, index) => rowIndexById.set(row.id, index));

    const groupColIds = [...new Set(group.map((w) => colIdByIndex[w.index] ?? -1))];
    const columnIndexById = new Map<number, number>();
    groupColIds
      .sort((a, b) => (colOrder.get(a) ?? 0) - (colOrder.get(b) ?? 0))
      .forEach((id, index) => columnIndexById.set(id, index));

    const rowCount = rowIndexById.size;
    const columnCount = columnIndexById.size;
    // 每个格子都显式存在；空格子是空数组。
    const grid: ImageSummary[][][] = Array.from({ length: rowCount }, () =>
      Array.from({ length: columnCount }, () => [] as ImageSummary[]),
    );

    for (const w of group) {
      const row = rowIndexById.get(rowIdByIndex[w.index] ?? -1);
      const column = columnIndexById.get(colIdByIndex[w.index] ?? -1);
      if (row === undefined || column === undefined) continue;
      grid[row]?.[column]?.push(w.item);
    }

    // 列优先展开，保持既有组内输出顺序：先第一列从上到下，再第二列从上到下。
    const items: ImageSummary[] = [];
    for (let column = 0; column < columnCount; column += 1) {
      for (let row = 0; row < rowCount; row += 1) {
        items.push(...(grid[row]?.[column] ?? []));
      }
    }

    result.push({ items, grid });
  }

  return result;
}
