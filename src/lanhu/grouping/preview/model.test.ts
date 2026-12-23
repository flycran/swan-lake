import { describe, expect, it } from 'vitest';
import type { ImageSummary } from '../../../api';
import { createItemAt, groupPalette } from './model';

const item = (
  id: string,
  position_x: number,
  position_y: number,
  width = 100,
  height = 50,
): ImageSummary => ({
  id,
  name: id,
  position_x,
  position_y,
  width,
  height,
  url: '',
  type: '',
  sub_type: '',
  latest_version: '',
  layout_data: '',
});

describe('createItemAt', () => {
  it('在鼠标位置居中创建唯一节点', () => {
    const created = createItemAt([item('a', 0, 0)], { x: 200, y: 150 });

    expect(created).toMatchObject({
      id: 'node-1',
      name: '节点 1',
      position_x: 110,
      position_y: 90,
      width: 180,
      height: 120,
    });
  });

  it('id 冲突时继续向后寻找', () => {
    const items = [item('node-1', 0, 0), item('node-3', 0, 0)];

    expect(createItemAt(items, { x: 0, y: 0 }).id).toBe('node-4');
  });
});

describe('groupPalette', () => {
  it('同一个组号颜色稳定', () => {
    expect(groupPalette(7)).toEqual(groupPalette(7));
    expect(groupPalette(0).chip).not.toBe(groupPalette(1).chip);
  });
});
