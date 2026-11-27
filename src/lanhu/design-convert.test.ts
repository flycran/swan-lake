import { describe, expect, it } from 'vitest';
import { convertDesignSource, type DesignSourceKind } from './design-convert';
import type { SketchDocument, SketchNodeInfo } from './design-model';

interface DocInput {
  meta: Record<string, unknown>;
  artboard: Record<string, unknown> & { layers: Record<string, unknown>[] };
}

/** 最小源文档：单画板 + 指定层（源层总是携带 visible） */
function makeDoc(layers: Record<string, unknown>[]): DocInput {
  return {
    meta: { device: 'Web @1x', sliceScale: 2 },
    artboard: {
      id: 'root-uuid',
      name: 'Root',
      type: 'artboard',
      frame: { left: 0, top: 0, width: 100, height: 100 },
      layers: layers.map((layer) => ({ visible: true, ...layer })),
    },
  };
}

function convert(doc: DocInput, kind: DesignSourceKind): SketchDocument {
  return convertDesignSource(doc, kind);
}

function at(doc: SketchDocument, index: number): SketchNodeInfo {
  const node = doc.info[index];
  if (!node) throw new Error(`info[${index}] 不存在`);
  return node;
}

const LAYOUT_FIELDS = [
  'itemSpacing',
  'paddingLeft',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
] as const;

describe('auto-layout 间距透传', () => {
  it('层上的间距字段原样写出，缺失则不写', () => {
    const doc = convert(
      makeDoc([
        {
          id: 'a',
          name: 'with-spacing',
          type: 'artboard',
          frame: { left: 0, top: 0, width: 100, height: 100 },
          itemSpacing: 12,
          paddingLeft: 1,
          paddingTop: 2,
          paddingRight: 3,
          paddingBottom: 4,
        },
        {
          id: 'b',
          name: 'without-spacing',
          type: 'artboard',
          frame: { left: 0, top: 0, width: 100, height: 100 },
        },
      ]),
      'd2c-figma',
    );

    const root = at(doc, 0);
    const withSpacing = at(doc, 1);
    const withoutSpacing = at(doc, 2);
    expect(withSpacing.itemSpacing).toBe(12);
    expect(withSpacing.paddingLeft).toBe(1);
    expect(withSpacing.paddingTop).toBe(2);
    expect(withSpacing.paddingRight).toBe(3);
    expect(withSpacing.paddingBottom).toBe(4);
    for (const field of LAYOUT_FIELDS) {
      expect(Object.hasOwn(withoutSpacing, field)).toBe(false);
      expect(Object.hasOwn(root, field)).toBe(false);
    }
  });

  it('画板上的间距字段同样透传', () => {
    const input = makeDoc([]);
    Object.assign(input.artboard, {
      itemSpacing: 6,
      paddingLeft: 7,
      paddingTop: 8,
      paddingRight: 9,
      paddingBottom: 10,
    });

    const root = at(convert(input, 'd2c-figma'), 0);
    expect(root.itemSpacing).toBe(6);
    expect(root.paddingLeft).toBe(7);
    expect(root.paddingTop).toBe(8);
    expect(root.paddingRight).toBe(9);
    expect(root.paddingBottom).toBe(10);
  });
});

describe('MasterGo 根画板挂载', () => {
  it('根画板使用固定 id，直接子层挂载到它', () => {
    const doc = convert(
      makeDoc([
        {
          id: 'child-a',
          name: 'child-a',
          type: 'artboard',
          frame: { left: 0, top: 0, width: 100, height: 100 },
        },
        {
          name: 'child-without-id',
          type: 'artboard',
          frame: { left: 0, top: 0, width: 100, height: 100 },
        },
      ]),
      'd2c-master',
    );

    expect(at(doc, 0).id).toBe('master-root-artboard');
    const children = doc.info.slice(1);
    expect(children).toHaveLength(2);
    for (const child of children) {
      expect(child.parentID).toBe('master-root-artboard');
      expect(child.id).toMatch(/^(child-a|mg-layer-\d+)$/);
    }
  });

  it('其他链路保留源画板 id', () => {
    expect(at(convert(makeDoc([]), 'd2c-figma'), 0).id).toBe('root-uuid');
  });
});
