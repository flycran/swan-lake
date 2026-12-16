import { describe, expect, it } from 'vitest';
import type { ImageSummary } from '../../api';
import { groupItemsByGrid } from './group';

const item = (id: string, x: number, y: number, width: number, height: number): ImageSummary => ({
  id,
  name: id,
  position_x: x,
  position_y: y,
  width,
  height,
  url: '',
  type: '',
  sub_type: '',
  latest_version: '',
  layout_data: '',
});

describe('groupItemsByGrid', () => {
  it('横向重叠但 y 有微小偏差时仍归为一组', () => {
    const groups = groupItemsByGrid([item('a', 0, 0, 100, 100), item('b', 150, 1.5, 200, 100)], {
      eps: 5,
    });

    expect(groups).toHaveLength(1);
    expect(groups[0]?.items).toHaveLength(2);
  });

  it('纵向重叠但 x 有微小偏差时仍归为一组', () => {
    const groups = groupItemsByGrid([item('a', 0, 0, 100, 100), item('b', 1.5, 150, 100, 200)], {
      eps: 5,
    });

    expect(groups).toHaveLength(1);
    expect(groups[0]?.items).toHaveLength(2);
  });

  it('输出显式网格并保留空格子', () => {
    const groups = groupItemsByGrid(
      [
        item('top-left', 0, 0, 100, 100),
        item('top-right', 150, 0, 100, 100),
        item('bottom-left', 0, 150, 100, 100),
      ],
      { eps: 5 },
    );

    expect(groups).toHaveLength(1);
    expect(groups[0]?.grid).toEqual([
      [
        [expect.objectContaining({ id: 'top-left' })],
        [expect.objectContaining({ id: 'top-right' })],
      ],
      [[expect.objectContaining({ id: 'bottom-left' })], []],
    ]);
  });
});
