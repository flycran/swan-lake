export interface Rect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** 可选展示名；原始 images 响应里的 name。 */
  name?: string;
}

export interface RowBand {
  y: number;
  items: Rect[];
}

export interface ColumnBand {
  x: number;
  w: number;
  items: Rect[];
}

export interface Cell {
  id: string;
  row?: number;
  column: number;
  kind: 'row' | 'continuation';
}

export interface PartitionResult {
  rows: RowBand[];
  columns: ColumnBand[];
  continuations: Rect[];
  cells: Cell[];
}

export interface LayoutBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BoardBlock {
  index: number;
  bounds: LayoutBounds;
  rowIndexes: number[];
  items: Rect[];
}

export interface RowOptions {
  /** 同一行允许的 top y 偏差；0 表示严格相等 */
  rowEpsilon?: number;
}

export interface BlockOptions {
  /** 垂直阈值系数：threshold = max(rowHeight) * rowGapFactor + extraVerticalGap */
  rowGapFactor?: number;
  /** 额外垂直间距，单位与画板坐标一致 */
  extraVerticalGap?: number;
  /** 允许左右两个块合并的最大水平空隙 */
  horizontalGap?: number;
}

interface RowUnit {
  rowIndex: number;
  row: RowBand;
  rowHeight: number;
  items: Rect[];
  bounds: LayoutBounds;
}

interface Level {
  y: number;
  items: Rect[];
}

/**
 * 单块布局划分原型。
 *
 * 前提：
 * - 同一行的 y 严格相等
 * - 同一列的 x 严格相等，且宽度相等
 * - 只处理一个视觉块
 *
 * 规则：
 * 1. 按 y 严格分行
 * 2. 同一 y 层内，相邻画板水平间距 > 前一个画板宽度时切成不同行
 * 3. 下方画板 top < 当前行 rowBottom -> 行下列
 * 4. 下方画板 top >= rowBottom 且同层 >= 2 个 -> 新行
 * 5. 下方画板 top >= rowBottom 但只有 1 个：
 *    - 上方同列已有画板 -> 行下列
 *    - 否则 -> 新行
 */
export function partitionRectLayout(
  items: readonly Rect[],
  options: RowOptions = {},
): PartitionResult {
  validateItems(items);
  if (items.length === 0) return { rows: [], columns: [], continuations: [], cells: [] };

  const rowEpsilon = Math.max(0, options.rowEpsilon ?? 0);
  const sorted = [...items].sort(compareRect);
  const columns = buildColumns(sorted);
  const columnById = new Map<string, number>();
  for (const [index, column] of columns.entries()) {
    for (const item of column.items) columnById.set(item.id, index);
  }

  const levels = buildLevels(sorted, rowEpsilon);
  const rows: RowBand[] = [];
  const continuations: Rect[] = [];
  let currentRow: RowBand | undefined;

  for (const level of levels) {
    const segments = splitLevelByGap(level.items);

    for (const segment of segments) {
      const levelItems = [...segment].sort(compareX);

      if (currentRow === undefined) {
        currentRow = { y: level.y, items: levelItems };
        rows.push(currentRow);
        continue;
      }

      const rowBottom = Math.max(...currentRow.items.map((item) => item.y + item.h));

      // 没有同列上方画板的元素是“列首”。列首必须开启新行，
      // 即使它的 top 落在上一行的垂直范围内，也不能算行下列。
      const hasNewColumn = levelItems.some(
        (item) => !hasSameColumnAbove(item, columns[columnById.get(item.id)!]!),
      );
      if (hasNewColumn) {
        currentRow = { y: level.y, items: levelItems };
        rows.push(currentRow);
        continue;
      }

      // 以下都是已有列的延续。落在当前行垂直范围内 -> 行下列。
      if (level.y < rowBottom) {
        continuations.push(...levelItems);
        continue;
      }

      // 已有列在上一行下方严格 top 对齐且数量 >= 2 -> 新行。
      if (levelItems.length >= 2) {
        currentRow = { y: level.y, items: levelItems };
        rows.push(currentRow);
        continue;
      }

      // 单个已有列元素在上一行下方 -> 行下列。
      continuations.push(levelItems[0]!);
    }
  }

  const sortedContinuations = [...continuations].sort(compareRect);
  const rowIndexById = new Map<string, number>();
  for (const [index, row] of rows.entries()) {
    for (const item of row.items) rowIndexById.set(item.id, index);
  }

  const cells: Cell[] = sorted.map((item) => {
    const row = rowIndexById.get(item.id);
    return {
      id: item.id,
      ...(row === undefined ? {} : { row }),
      column: columnById.get(item.id)!,
      kind: row === undefined ? 'continuation' : 'row',
    };
  });

  return { rows, columns, continuations: sortedContinuations, cells };
}

/**
 * 分行之后再做视觉分块。
 *
 * 每一行连同它下面的行下列先组成一个整体 row unit，然后按 row unit
 * 包围盒之间的二维空白距离聚类：水平、垂直都足够近才算同一块。
 * 和分行算法解耦，每个画板只会落在一个块里。
 *
 * 注意不能要求“水平投影有重叠”：两个画板只要 top y 差几像素就会被拆成
 * 两行，而这两行的 x 区间往往不重叠，用重叠做门槛会把明明挨着的画板判成
 * 两个块。这里改成比较两块的空白距离（重叠记 0）。
 */
export function partitionBlocks(
  result: PartitionResult,
  items: readonly Rect[],
  options: BlockOptions = {},
): BoardBlock[] {
  if (result.rows.length === 0) return [];

  const rowGapFactor = Math.max(0, options.rowGapFactor ?? 1);
  const extraVerticalGap = Math.max(0, options.extraVerticalGap ?? 0);
  const horizontalGap = Math.max(0, options.horizontalGap ?? 0);

  const rowColumnIndex = new Map<string, Array<{ rowIndex: number; y: number }>>();
  const units: RowUnit[] = result.rows.map((row, rowIndex) => {
    const rowBounds = boundsOf(row.items);
    const rowHeight = Math.max(...row.items.map((item) => item.h));
    for (const item of row.items) {
      const key = `${item.x}|${item.w}`;
      const entries = rowColumnIndex.get(key);
      if (entries) entries.push({ rowIndex, y: item.y });
      else rowColumnIndex.set(key, [{ rowIndex, y: item.y }]);
    }
    return {
      rowIndex,
      row,
      rowHeight,
      items: [...row.items],
      bounds: rowBounds,
    };
  });

  for (const continuation of result.continuations) {
    const key = `${continuation.x}|${continuation.w}`;
    const candidates = rowColumnIndex.get(key) ?? [];
    const above = candidates
      .filter((candidate) => candidate.y <= continuation.y)
      .sort((a, b) => b.y - a.y)[0];

    let target = above?.rowIndex;
    if (target === undefined) {
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const unit of units) {
        const distance = Math.abs(continuation.y - unit.row.y);
        if (distance < bestDistance) {
          bestDistance = distance;
          target = unit.rowIndex;
        }
      }
    }
    if (target !== undefined) units[target]!.items.push(continuation);
  }

  for (const unit of units) unit.bounds = boundsOf(unit.items);

  const parents = units.map((_, index) => index);
  const find = (index: number): number => {
    const parent = parents[index]!;
    if (parent === index) return index;
    const root = find(parent);
    parents[index] = root;
    return root;
  };
  const union = (a: number, b: number): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parents[rootB] = rootA;
  };

  const horizontalGapLimit = horizontalGap > 0 ? horizontalGap : estimateHorizontalGapLimit(units);

  for (let i = 0; i < units.length; i += 1) {
    for (let j = i + 1; j < units.length; j += 1) {
      const a = units[i]!;
      const b = units[j]!;

      // 两个 row unit 包围盒之间的空白距离；重叠时为 0。
      const gapX = Math.max(
        0,
        Math.max(a.bounds.x, b.bounds.x) -
          Math.min(a.bounds.x + a.bounds.w, b.bounds.x + b.bounds.w),
      );
      if (gapX > horizontalGapLimit) continue;

      const gapY = Math.max(
        0,
        Math.max(a.bounds.y, b.bounds.y) -
          Math.min(a.bounds.y + a.bounds.h, b.bounds.y + b.bounds.h),
      );
      const verticalLimit = Math.max(a.rowHeight, b.rowHeight) * rowGapFactor + extraVerticalGap;
      if (gapY <= verticalLimit) union(i, j);
    }
  }

  const grouped = new Map<number, RowUnit[]>();
  for (const [index, unit] of units.entries()) {
    const root = find(index);
    const group = grouped.get(root);
    if (group) group.push(unit);
    else grouped.set(root, [unit]);
  }

  return [...grouped.values()]
    .map((group) => {
      const blockItems = group.flatMap((unit) => unit.items);
      return {
        index: 0,
        bounds: boundsOf(blockItems),
        rowIndexes: group.map((unit) => unit.rowIndex).sort((a, b) => a - b),
        items: blockItems,
      };
    })
    .sort((a, b) => a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x)
    .map((block, index) => ({ ...block, index }));
}

/**
 * 水平方向的默认合并阈值。
 *
 * 行内相邻画板的间距就是设计师眼中的“块内间距”，取它的 2 倍作为上限；
 * 如果整个布局里每行都只有一个画板（没有行内参照），退回到画板宽度的 25%，
 * 这样左右相邻、只是 y 差几像素的画板不会被判成两个块。
 */
function estimateHorizontalGapLimit(units: readonly RowUnit[]): number {
  const gaps: number[] = [];
  const widths: number[] = [];
  for (const unit of units) {
    const rowItems = [...unit.row.items].sort(compareX);
    for (const item of rowItems) widths.push(item.w);
    for (let index = 1; index < rowItems.length; index += 1) {
      const previous = rowItems[index - 1]!;
      const current = rowItems[index]!;
      gaps.push(Math.max(0, current.x - (previous.x + previous.w)));
    }
  }
  const medianGap = median(gaps) ?? 0;
  const medianWidth = median(widths) ?? 0;
  return Math.max(medianGap * 2, medianWidth * 0.25);
}

function median(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function boundsOf(items: readonly Rect[]): LayoutBounds {
  if (items.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...items.map((item) => item.x));
  const y = Math.min(...items.map((item) => item.y));
  const right = Math.max(...items.map((item) => item.x + item.w));
  const bottom = Math.max(...items.map((item) => item.y + item.h));
  return { x, y, w: right - x, h: bottom - y };
}

function validateItems(items: readonly Rect[]): void {
  const ids = new Set<string>();
  for (const item of items) {
    if (item.id.trim().length === 0) throw new RangeError('id 不能为空');
    if (ids.has(item.id)) throw new RangeError(`id 重复：${item.id}`);
    ids.add(item.id);

    for (const [field, value] of [
      ['x', item.x],
      ['y', item.y],
      ['w', item.w],
      ['h', item.h],
    ] as const) {
      if (!Number.isFinite(value)) throw new TypeError(`${item.id}.${field} 必须是有限数字`);
    }
    if (item.w <= 0 || item.h <= 0) throw new RangeError(`${item.id} 的宽高必须大于 0`);
  }
}

function buildLevels(items: readonly Rect[], rowEpsilon: number): Level[] {
  const levels: Level[] = [];
  for (const item of items) {
    const last = levels[levels.length - 1];
    if (last && item.y - last.y <= rowEpsilon) last.items.push(item);
    else levels.push({ y: item.y, items: [item] });
  }
  return levels;
}

function splitLevelByGap(items: readonly Rect[]): Rect[][] {
  const sorted = [...items].sort(compareX);
  const segments: Rect[][] = [];
  let current: Rect[] = [];
  let previousRight = Number.NEGATIVE_INFINITY;

  for (const item of sorted) {
    if (current.length > 0) {
      const previous = current[current.length - 1]!;
      const gap = item.x - previousRight;
      if (gap > previous.w) {
        segments.push(current);
        current = [];
      }
    }

    current.push(item);
    previousRight = item.x + item.w;
  }

  if (current.length > 0) segments.push(current);
  return segments;
}

function buildColumns(items: readonly Rect[]): ColumnBand[] {
  const byKey = new Map<string, ColumnBand>();
  for (const item of items) {
    const key = `${item.x}|${item.w}`;
    const column = byKey.get(key);
    if (column) column.items.push(item);
    else byKey.set(key, { x: item.x, w: item.w, items: [item] });
  }

  return [...byKey.values()]
    .map((column) => ({ ...column, items: [...column.items].sort(compareY) }))
    .sort((a, b) => a.x - b.x || a.w - b.w);
}

function hasSameColumnAbove(item: Rect, column: ColumnBand): boolean {
  return column.items.some((candidate) => candidate.id !== item.id && candidate.y < item.y);
}

function compareRect(a: Rect, b: Rect): number {
  return a.y - b.y || a.x - b.x || a.id.localeCompare(b.id);
}

function compareX(a: Rect, b: Rect): number {
  return a.x - b.x || a.id.localeCompare(b.id);
}

function compareY(a: Rect, b: Rect): number {
  return a.y - b.y || a.x - b.x || a.id.localeCompare(b.id);
}
