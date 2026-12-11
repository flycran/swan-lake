import type { Rect } from './layout';

export interface LayoutSample {
  name: string;
  note: string;
  items: Rect[];
  expected: {
    rows: string[][];
    columns: Array<{ x: number; w: number; ids: string[] }>;
    continuations: string[];
  };
}

const r = (id: string, x: number, y: number, w = 100, h = 100): Rect => ({ id, x, y, w, h });

export const layoutSamples: LayoutSample[] = [
  {
    name: 'empty',
    note: '没有画板',
    items: [],
    expected: { rows: [], columns: [], continuations: [] },
  },
  {
    name: 'single',
    note: '一个矩形：一行一列',
    items: [r('a', 0, 0)],
    expected: {
      rows: [['a']],
      columns: [{ x: 0, w: 100, ids: ['a'] }],
      continuations: [],
    },
  },
  {
    name: 'two-horizontal',
    note: '两个矩形同一行',
    items: [r('a', 0, 0), r('b', 200, 0)],
    expected: {
      rows: [['a', 'b']],
      columns: [
        { x: 0, w: 100, ids: ['a'] },
        { x: 200, w: 100, ids: ['b'] },
      ],
      continuations: [],
    },
  },
  {
    name: 'two-vertical',
    note: '两个矩形同一列：下面一个是行下列',
    items: [r('a', 0, 0), r('b', 0, 200)],
    expected: {
      rows: [['a']],
      columns: [{ x: 0, w: 100, ids: ['a', 'b'] }],
      continuations: ['b'],
    },
  },
  {
    name: 'two-diagonal',
    note: '两个矩形既不共行也不共列：两行两列',
    items: [r('a', 0, 0), r('b', 200, 200)],
    expected: {
      rows: [['a'], ['b']],
      columns: [
        { x: 0, w: 100, ids: ['a'] },
        { x: 200, w: 100, ids: ['b'] },
      ],
      continuations: [],
    },
  },
  {
    name: 'three-horizontal',
    note: '三个矩形同一行',
    items: [r('a', 0, 0), r('b', 100, 0), r('c', 200, 0)],
    expected: {
      rows: [['a', 'b', 'c']],
      columns: [
        { x: 0, w: 100, ids: ['a'] },
        { x: 100, w: 100, ids: ['b'] },
        { x: 200, w: 100, ids: ['c'] },
      ],
      continuations: [],
    },
  },
  {
    name: 'three-vertical',
    note: '三个矩形同一列：后两个是行下列',
    items: [r('a', 0, 0), r('b', 0, 100), r('c', 0, 200)],
    expected: {
      rows: [['a']],
      columns: [{ x: 0, w: 100, ids: ['a', 'b', 'c'] }],
      continuations: ['b', 'c'],
    },
  },
  {
    name: 'three-L',
    note: '上面两个、下面一个挂在左列：下面一个是行下列',
    items: [r('a', 0, 0), r('b', 100, 0), r('c', 0, 100)],
    expected: {
      rows: [['a', 'b']],
      columns: [
        { x: 0, w: 100, ids: ['a', 'c'] },
        { x: 100, w: 100, ids: ['b'] },
      ],
      continuations: ['c'],
    },
  },
  {
    name: 'same-row-different-heights',
    note: '同一行高度不同，不影响行判断',
    items: [r('a', 0, 0, 100, 50), r('b', 100, 0, 100, 100), r('c', 200, 0, 100, 200)],
    expected: {
      rows: [['a', 'b', 'c']],
      columns: [
        { x: 0, w: 100, ids: ['a'] },
        { x: 100, w: 100, ids: ['b'] },
        { x: 200, w: 100, ids: ['c'] },
      ],
      continuations: [],
    },
  },
  {
    name: 'row-2x3',
    note: '规则 2×3：两行三列',
    items: [
      r('a', 0, 0),
      r('b', 100, 0),
      r('c', 200, 0),
      r('d', 0, 200),
      r('e', 100, 200),
      r('f', 200, 200),
    ],
    expected: {
      rows: [
        ['a', 'b', 'c'],
        ['d', 'e', 'f'],
      ],
      columns: [
        { x: 0, w: 100, ids: ['a', 'd'] },
        { x: 100, w: 100, ids: ['b', 'e'] },
        { x: 200, w: 100, ids: ['c', 'f'] },
      ],
      continuations: [],
    },
  },
  {
    name: 'grid-3x2',
    note: '图 1：两行都严格 top 对齐，直接两行',
    items: [
      r('a', 0, 0),
      r('b', 200, 0),
      r('c', 400, 0),
      r('d', 0, 180),
      r('e', 200, 180),
      r('f', 400, 180),
    ],
    expected: {
      rows: [
        ['a', 'b', 'c'],
        ['d', 'e', 'f'],
      ],
      columns: [
        { x: 0, w: 100, ids: ['a', 'd'] },
        { x: 200, w: 100, ids: ['b', 'e'] },
        { x: 400, w: 100, ids: ['c', 'f'] },
      ],
      continuations: [],
    },
  },
  {
    name: 'row-with-column-below',
    note: '图 2：下方左右落在上一行垂直范围内，中间是单个同列画板，全部判行下列',
    items: [
      r('a', 0, 0, 100, 100),
      r('b', 200, 0, 100, 145),
      r('c', 400, 0, 100, 85),
      r('d', 0, 120, 100, 100),
      r('e', 200, 155, 100, 70),
      r('f', 400, 125, 100, 70),
    ],
    expected: {
      rows: [['a', 'b', 'c']],
      columns: [
        { x: 0, w: 100, ids: ['a', 'd'] },
        { x: 200, w: 100, ids: ['b', 'e'] },
        { x: 400, w: 100, ids: ['c', 'f'] },
      ],
      continuations: ['d', 'f', 'e'],
    },
  },
  {
    name: 'row-after-tallest',
    note: '图 3：下方三个从上一行最大 bottom 之后开始，严格 top 对齐，判新行',
    items: [
      r('a', 0, 0, 100, 150),
      r('b', 200, 0, 100, 250),
      r('c', 400, 0, 100, 100),
      r('d', 0, 260),
      r('e', 200, 260),
      r('f', 400, 260),
    ],
    expected: {
      rows: [
        ['a', 'b', 'c'],
        ['d', 'e', 'f'],
      ],
      columns: [
        { x: 0, w: 100, ids: ['a', 'd'] },
        { x: 200, w: 100, ids: ['b', 'e'] },
        { x: 400, w: 100, ids: ['c', 'f'] },
      ],
      continuations: [],
    },
  },
  {
    name: 'new-column-inside-row',
    note: 'b 是新列列首，虽然 top 落在上一行垂直范围内，也必须开启新行',
    items: [r('a', 0, 0, 100, 145), r('b', 200, 150, 100, 145)],
    expected: {
      rows: [['a'], ['b']],
      columns: [
        { x: 0, w: 100, ids: ['a'] },
        { x: 200, w: 100, ids: ['b'] },
      ],
      continuations: [],
    },
  },
  {
    name: 'two-rows-partial-aligned',
    note: '第二行只有一个画板，且与第一行左列同列：判行下列',
    items: [r('a', 0, 0), r('b', 200, 0), r('c', 0, 200)],
    expected: {
      rows: [['a', 'b']],
      columns: [
        { x: 0, w: 100, ids: ['a', 'c'] },
        { x: 200, w: 100, ids: ['b'] },
      ],
      continuations: ['c'],
    },
  },
  {
    name: 'two-rows-partial-new',
    note: '第二行只有一个画板，但不在任何已有列下：判新行',
    items: [r('a', 0, 0), r('b', 200, 0), r('c', 100, 200)],
    expected: {
      rows: [['a', 'b'], ['c']],
      columns: [
        { x: 0, w: 100, ids: ['a'] },
        { x: 100, w: 100, ids: ['c'] },
        { x: 200, w: 100, ids: ['b'] },
      ],
      continuations: [],
    },
  },
  {
    name: 'mixed-3-level',
    note: '第一行两个、第二行两个严格对齐成新行、第三行一个同列画板判行下列',
    items: [r('a', 0, 0), r('b', 200, 0), r('c', 0, 120), r('d', 200, 120), r('e', 0, 240)],
    expected: {
      rows: [
        ['a', 'b'],
        ['c', 'd'],
      ],
      columns: [
        { x: 0, w: 100, ids: ['a', 'c', 'e'] },
        { x: 200, w: 100, ids: ['b', 'd'] },
      ],
      continuations: ['e'],
    },
  },
  {
    name: 'boundary-column-at-row-bottom',
    note: '下方 top 正好等于上一行 bottom：单个同列画板判行下列',
    items: [r('a', 0, 0), r('b', 0, 100)],
    expected: {
      rows: [['a']],
      columns: [{ x: 0, w: 100, ids: ['a', 'b'] }],
      continuations: ['b'],
    },
  },
  {
    name: 'same-x-different-width',
    note: '同一 x 但宽度不同：不视为同列，单个画板判新行',
    items: [r('a', 0, 0, 100), r('b', 0, 200, 120)],
    expected: {
      rows: [['a'], ['b']],
      columns: [
        { x: 0, w: 100, ids: ['a'] },
        { x: 0, w: 120, ids: ['b'] },
      ],
      continuations: [],
    },
  },
  {
    name: 'three-staggered',
    note: '下方两个都落在上一行垂直范围内：全部判行下列',
    items: [
      r('a', 0, 0, 100, 100),
      r('b', 200, 0, 100, 120),
      r('c', 400, 0, 100, 80),
      r('d', 0, 110),
      r('e', 400, 115),
    ],
    expected: {
      rows: [['a', 'b', 'c']],
      columns: [
        { x: 0, w: 100, ids: ['a', 'd'] },
        { x: 200, w: 100, ids: ['b'] },
        { x: 400, w: 100, ids: ['c', 'e'] },
      ],
      continuations: ['d', 'e'],
    },
  },
  {
    name: 'three-two-rows-new',
    note: '第二行两个画板严格对齐：即使其中一个换了列，也整体判新行',
    items: [r('a', 0, 0), r('b', 200, 0), r('c', 0, 200), r('d', 150, 200)],
    expected: {
      rows: [
        ['a', 'b'],
        ['c', 'd'],
      ],
      columns: [
        { x: 0, w: 100, ids: ['a', 'c'] },
        { x: 150, w: 100, ids: ['d'] },
        { x: 200, w: 100, ids: ['b'] },
      ],
      continuations: [],
    },
  },
  {
    name: 'mixed-inside-and-after',
    note: '一个下方画板落在行内，一个在行后但同列：两个都判行下列',
    items: [r('a', 0, 0, 100, 50), r('b', 200, 0, 100, 200), r('c', 0, 60), r('d', 200, 210)],
    expected: {
      rows: [['a', 'b']],
      columns: [
        { x: 0, w: 100, ids: ['a', 'c'] },
        { x: 200, w: 100, ids: ['b', 'd'] },
      ],
      continuations: ['c', 'd'],
    },
  },
];
