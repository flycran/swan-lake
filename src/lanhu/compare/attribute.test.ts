import { describe, expect, it } from 'vitest';
import type { SketchLayerNode } from '../design/tree';
import { attributeRegion, collectLayerRects } from './attribute';
import type { DesignRect } from './raster';

function node(
  partial: Partial<SketchLayerNode> & { children?: SketchLayerNode[] },
): SketchLayerNode {
  return { level: 0, children: [], ...partial } as SketchLayerNode;
}

function tree(): SketchLayerNode {
  return node({
    id: 'root',
    name: '画板',
    left: 0,
    top: 0,
    width: 100,
    height: 100,
    level: 0,
    children: [
      node({
        id: 'group',
        name: '卡片',
        type: 'frame',
        left: 10,
        top: 20,
        width: 50,
        height: 40,
        level: 1,
        children: [
          node({
            id: 'button',
            name: '按钮',
            type: 'shape',
            left: 20,
            top: 30,
            width: 10,
            height: 10,
            level: 2,
          }),
        ],
      }),
      node({
        id: 'zero',
        left: 0,
        top: 0,
        width: 0,
        height: 0,
        level: 1,
      }),
    ],
  });
}

function rect(x: number, y: number, width: number, height: number): DesignRect {
  return { x, y, width, height };
}

describe('collectLayerRects', () => {
  it('拍平图层并跳过根节点与零尺寸节点', () => {
    const rects = collectLayerRects(tree());

    expect(rects.map((item) => item.lid)).toEqual(['group', 'button']);
    expect(rects[0]).toMatchObject({ x: 10, y: 20, width: 50, height: 40 });
  });
});

describe('attributeRegion', () => {
  it('优先归属更深、面积更小的节点', () => {
    const hits = attributeRegion(rect(20, 30, 10, 10), collectLayerRects(tree()));

    expect(hits[0]?.lid).toBe('button');
    expect(hits[1]?.lid).toBe('group');
  });

  it('父子同几何时优先更深的节点', () => {
    const root = node({
      id: 'root',
      left: 0,
      top: 0,
      width: 100,
      height: 100,
      children: [
        node({
          id: 'outer',
          left: 10,
          top: 10,
          width: 40,
          height: 40,
          level: 1,
          children: [
            node({
              id: 'inner',
              left: 10,
              top: 10,
              width: 40,
              height: 40,
              level: 2,
            }),
          ],
        }),
      ],
    });

    const hits = attributeRegion(rect(10, 10, 40, 40), collectLayerRects(root));

    expect(hits[0]?.lid).toBe('inner');
  });

  it('slice 类型降权', () => {
    const root = node({
      id: 'root',
      left: 0,
      top: 0,
      width: 100,
      height: 100,
      children: [
        node({
          id: 'slice',
          type: 'slice',
          left: 10,
          top: 10,
          width: 20,
          height: 20,
          level: 1,
        }),
        node({
          id: 'shape',
          type: 'shape',
          left: 10,
          top: 10,
          width: 20,
          height: 20,
          level: 1,
        }),
      ],
    });

    const hits = attributeRegion(rect(10, 10, 20, 20), collectLayerRects(root));

    expect(hits[0]?.lid).toBe('shape');
  });

  it('部分覆盖时返回 coverage', () => {
    const hits = attributeRegion(rect(10, 10, 20, 20), [
      {
        lid: 'half',
        type: 'shape',
        level: 1,
        x: 10,
        y: 10,
        width: 10,
        height: 20,
      },
    ]);

    expect(hits).toHaveLength(1);
    expect(hits[0]?.coverage).toBeCloseTo(0.5);
  });

  it('没有相交节点时返回空', () => {
    const hits = attributeRegion(rect(200, 200, 10, 10), collectLayerRects(tree()));

    expect(hits).toEqual([]);
  });

  it('重复 lid 只保留一次', () => {
    const hits = attributeRegion(rect(10, 10, 20, 20), [
      { lid: 'same', level: 1, x: 10, y: 10, width: 20, height: 20 },
      { lid: 'same', level: 2, x: 10, y: 10, width: 20, height: 20 },
    ]);

    expect(hits).toHaveLength(1);
    expect(hits[0]?.lid).toBe('same');
  });
});
