import { describe, expect, it } from 'bun:test';
import { partitionBlocks, partitionRectLayout } from './layout';
import { layoutSamples } from './samples';

describe('partitionRectLayout', () => {
  for (const sample of layoutSamples) {
    it(`${sample.name} · ${sample.note}`, () => {
      const result = partitionRectLayout(sample.items);

      expect(result.rows.map((row) => row.items.map((item) => item.id))).toEqual(
        sample.expected.rows,
      );
      expect(
        result.columns.map((column) => ({
          x: column.x,
          w: column.w,
          ids: column.items.map((item) => item.id),
        })),
      ).toEqual(sample.expected.columns);
      expect(result.continuations.map((item) => item.id)).toEqual(sample.expected.continuations);
    });
  }

  it('rowEpsilon 合并极小的 top y 偏差', () => {
    const items = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 200, y: 0.3, w: 100, h: 100 },
      { id: 'c', x: 400, y: 2.5, w: 100, h: 100 },
    ];

    expect(partitionRectLayout(items).rows.length).toBe(3);
    const result = partitionRectLayout(items, { rowEpsilon: 4 });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.items.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('rowEpsilon 不会把明显不同的 y 合并', () => {
    const items = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 200, y: 5, w: 100, h: 100 },
    ];

    expect(partitionRectLayout(items, { rowEpsilon: 4 }).rows.length).toBe(2);
  });

  it('cells 同时记录行、列和是否行下列', () => {
    const sample = layoutSamples.find((entry) => entry.name === 'mixed-3-level')!;
    const result = partitionRectLayout(sample.items);

    expect(result.cells.map((cell) => cell.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(result.cells.find((cell) => cell.id === 'a')).toEqual({
      id: 'a',
      row: 0,
      column: 0,
      kind: 'row',
    });
    expect(result.cells.find((cell) => cell.id === 'e')).toEqual({
      id: 'e',
      column: 0,
      kind: 'continuation',
    });
  });

  it('同一 y 层水平间距超过画板宽度 -> 拆成不同行', () => {
    const result = partitionRectLayout([
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 500, y: 0, w: 100, h: 100 },
    ]);

    expect(result.rows.map((row) => row.items.map((item) => item.id))).toEqual([['a'], ['b']]);
    expect(result.continuations).toEqual([]);
  });

  it('间距正好等于画板宽度 -> 仍然是同一行', () => {
    const result = partitionRectLayout([
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 200, y: 0, w: 100, h: 100 },
    ]);

    expect(result.rows.map((row) => row.items.map((item) => item.id))).toEqual([['a', 'b']]);
  });

  it('一行中间出现超大间距 -> 在间距处切开', () => {
    const result = partitionRectLayout([
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 100, y: 0, w: 100, h: 100 },
      { id: 'c', x: 500, y: 0, w: 100, h: 100 },
    ]);

    expect(result.rows.map((row) => row.items.map((item) => item.id))).toEqual([['a', 'b'], ['c']]);
  });

  it('阈值取前一个画板宽度：前一个窄、后一个宽仍会拆行', () => {
    const result = partitionRectLayout([
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 500, y: 0, w: 500, h: 100 },
    ]);

    expect(result.rows.map((row) => row.items.map((item) => item.id))).toEqual([['a'], ['b']]);
  });

  it('前一个画板较宽时允许更大的间距', () => {
    const result = partitionRectLayout([
      { id: 'a', x: 0, y: 0, w: 500, h: 100 },
      { id: 'b', x: 700, y: 0, w: 100, h: 100 },
    ]);

    expect(result.rows.map((row) => row.items.map((item) => item.id))).toEqual([['a', 'b']]);
  });

  it('宽画板允许更大的间距', () => {
    const result = partitionRectLayout([
      { id: 'a', x: 0, y: 0, w: 500, h: 100 },
      { id: 'b', x: 600, y: 0, w: 100, h: 100 },
    ]);

    expect(result.rows.map((row) => row.items.map((item) => item.id))).toEqual([['a', 'b']]);
  });

  it('规则网格分成一个块', () => {
    const items = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 100, y: 0, w: 100, h: 100 },
      { id: 'c', x: 0, y: 120, w: 100, h: 100 },
      { id: 'd', x: 100, y: 120, w: 100, h: 100 },
    ];
    const result = partitionRectLayout(items);
    const blocks = partitionBlocks(result, items);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.rowIndexes).toEqual([0, 1]);
    expect(blocks[0]?.items.map((item) => item.id).sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('同一 y 层被大间距切开后，各自列下的延续不会误判成新行', () => {
    const items = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'a2', x: 0, y: 120, w: 100, h: 100 },
      { id: 'b', x: 500, y: 0, w: 100, h: 100 },
      { id: 'b2', x: 500, y: 120, w: 100, h: 100 },
    ];
    const result = partitionRectLayout(items);

    expect(result.rows.map((row) => row.items.map((item) => item.id))).toEqual([['a'], ['b']]);
    expect(result.continuations.map((item) => item.id).sort()).toEqual(['a2', 'b2']);
  });

  it('行下列占据的垂直空间参与分块间距计算', () => {
    const items = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'a2', x: 0, y: 120, w: 100, h: 100 },
      { id: 'b', x: 0, y: 250, w: 100, h: 100 },
      { id: 'c', x: 200, y: 250, w: 100, h: 100 },
    ];
    const result = partitionRectLayout(items);
    const blocks = partitionBlocks(result, items);

    expect(result.continuations.map((item) => item.id)).toEqual(['a2']);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.rowIndexes).toEqual([0, 1]);
    expect(blocks[0]?.items.map((item) => item.id).sort()).toEqual(['a', 'a2', 'b', 'c']);
  });

  it('水平大间距分成两个块，行下列跟着各自列走', () => {
    const items = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'a2', x: 0, y: 120, w: 100, h: 100 },
      { id: 'b', x: 500, y: 0, w: 100, h: 100 },
      { id: 'b2', x: 500, y: 120, w: 100, h: 100 },
    ];
    const result = partitionRectLayout(items);
    const blocks = partitionBlocks(result, items);

    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.items.map((item) => item.id).sort()).toEqual(['a', 'a2']);
    expect(blocks[1]?.items.map((item) => item.id).sort()).toEqual(['b', 'b2']);
  });

  it('rowGapFactor 控制上下块合并', () => {
    const items = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 0, y: 250, w: 100, h: 100 },
      { id: 'c', x: 200, y: 250, w: 100, h: 100 },
    ];
    const result = partitionRectLayout(items);

    expect(partitionBlocks(result, items).length).toBe(2);
    expect(partitionBlocks(result, items, { rowGapFactor: 2 }).length).toBe(1);
  });

  it('extraVerticalGap 控制上下块合并', () => {
    const items = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 0, y: 250, w: 100, h: 100 },
      { id: 'c', x: 200, y: 250, w: 100, h: 100 },
    ];
    const result = partitionRectLayout(items);

    expect(partitionBlocks(result, items).length).toBe(2);
    expect(partitionBlocks(result, items, { extraVerticalGap: 100 }).length).toBe(1);
  });

  it('horizontalGap 控制左右块合并', () => {
    const items = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'a2', x: 0, y: 120, w: 100, h: 100 },
      { id: 'b', x: 500, y: 0, w: 100, h: 100 },
      { id: 'b2', x: 500, y: 120, w: 100, h: 100 },
    ];
    const result = partitionRectLayout(items);

    expect(partitionBlocks(result, items).length).toBe(2);
    expect(partitionBlocks(result, items, { horizontalGap: 500 }).length).toBe(1);
  });

  it('左右相邻、只是 top y 差几像素的画板仍然属于同一个块', () => {
    const items = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 120, y: 8, w: 100, h: 100 },
    ];
    const result = partitionRectLayout(items);

    // y 差 8px 超过行容差，确实是两行。
    expect(result.rows).toHaveLength(2);
    expect(partitionBlocks(result, items)).toHaveLength(1);
  });

  it('左右相邻但中间隔着明显空白时仍然分成两块', () => {
    const items = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 400, y: 8, w: 100, h: 100 },
    ];
    const result = partitionRectLayout(items);

    expect(result.rows).toHaveLength(2);
    expect(partitionBlocks(result, items)).toHaveLength(2);
  });

  it('同一列的纵向排列是一个块', () => {
    const items = [
      { id: 'a', x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', x: 0, y: 120, w: 100, h: 100 },
      { id: 'c', x: 0, y: 240, w: 100, h: 100 },
    ];
    const result = partitionRectLayout(items);
    const blocks = partitionBlocks(result, items);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.items.map((item) => item.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('重复 id 直接抛错', () => {
    expect(() =>
      partitionRectLayout([
        { id: 'a', x: 0, y: 0, w: 100, h: 100 },
        { id: 'a', x: 100, y: 0, w: 100, h: 100 },
      ]),
    ).toThrow('id 重复：a');
  });

  it('宽高必须大于 0', () => {
    expect(() => partitionRectLayout([{ id: 'a', x: 0, y: 0, w: 0, h: 100 }])).toThrow(
      '宽高必须大于 0',
    );
  });
});
