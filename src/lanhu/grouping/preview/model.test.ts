import { describe, expect, it } from 'vitest';
import type { ImageSummary } from '../../../api';
import { allBounds, createItemAt, groupBounds, groupPalette } from './model';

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

describe('groupBounds', () => {
  it('按组内画板包围盒并向外扩留白', () => {
    const group = [item('a', 10, 20, 100, 50), item('b', 200, 80, 50, 100)];

    expect(groupBounds(group, 12)).toEqual({
      x: -2,
      y: 8,
      width: 264,
      height: 184,
    });
    expect(allBounds(group)).toEqual({
      x: 10,
      y: 20,
      width: 240,
      height: 160,
    });
  });

  it('空组返回 null', () => {
    expect(groupBounds([])).toBeNull();
    expect(allBounds([])).toBeNull();
  });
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
