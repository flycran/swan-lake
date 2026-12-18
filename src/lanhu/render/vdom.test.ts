import { describe, expect, it } from 'vitest';
import figmaJson from '../../../mocks/figma_json.json';
import { convertDesignSource } from '../design/convert';
import type { SketchColor, SketchTextStyle } from '../design/model';
import { buildLayerTree, flattenLayerTree, type SketchLayerNode } from '../design/tree';
import { convertNodeStyle } from './style';
import type { LanhuDocument } from './vdom';
import { buildVirtualDOM, LanhuElementView } from './vdom';

/** mock 管线：figma 源 → 归一化 → 层树 */
const sourceTree = buildLayerTree(convertDesignSource(figmaJson, 'd2c-figma'));

/** 命中结果只会是带图层信息的 view */
function hitLayerId(element: LanhuElementView | null): string | undefined {
  return element?.info?.id;
}

function elementFromPoint(
  document: LanhuDocument,
  x: number,
  y: number,
  level?: number,
): LanhuElementView | null {
  return document.elementFromPoint(x, y, level);
}

function elementsFromPoint(document: LanhuDocument, x: number, y: number): LanhuElementView[] {
  return document.elementsFromPoint(x, y);
}

describe('虚拟 DOM 层', () => {
  const document = buildVirtualDOM(sourceTree);
  const root = document.artboardElement;

  it('画板根映射为 view 且携带 lid', () => {
    expect(root.tagName).toBe('VIEW');
    expect(root.getAttribute('lid')).toBe(sourceTree.id);
  });

  it('构建即写 style 属性，声明与 convertNodeStyle 结果一致', () => {
    expect(root.hasAttribute('style')).toBe(true);
    const views = Array.from(root.querySelectorAll('view')) as LanhuElementView[];
    expect(views.length).toBeGreaterThan(1);
    const target = views[1]!;
    const node = target.info;
    if (!node) throw new Error('WeakMap 数据挂载丢失');
    const expected = convertNodeStyle(node).style;
    const keys = Object.keys(expected);

    const style = target.style;
    expect([...style]).toEqual(keys);
    for (const key of keys) {
      expect(style.getPropertyValue(key)).toBe(String(expected[key]));
    }
    expect(target.style.width).toBe(expected.width);
    expect(target.style.getPropertyValue('not-a-property')).toBe('');
    expect(target.getAttribute('style')).toBe(
      keys.map((key) => `${key}: ${expected[key]};`).join(' '),
    );
  });

  it('标准入口：属性名大小写不敏感，样式保持构建时快照只读', () => {
    const children = Array.from(
      buildVirtualDOM(sourceTree).artboardElement.children,
    ) as LanhuElementView[];
    const preset = children[0]!;
    expect(preset.hasAttribute('style')).toBe(true);
    const sibling = children[1]!;
    expect(sibling.getAttribute('STYLE')).toBe(sibling.getAttribute('style'));
    expect(sibling.getAttribute('style')).not.toBeNull();
    const styleDescriptor = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(sibling),
      'style',
    );
    expect(styleDescriptor?.set).toBeUndefined();
  });

  it('富文本拆段：每段生成独立 text 并应用自身文本样式，父节点保留首段样式与整段文本', () => {
    const color = (r: number, g: number, b: number): SketchColor => ({
      r,
      g,
      b,
      a: 1,
      value: `#${[r, g, b].map((v) => v.toString(16)).join('')}`,
    });
    const run = (
      content: string,
      font: string,
      size: number,
      fill: SketchColor,
      style: string,
    ): SketchTextStyle => ({
      content,
      font,
      size,
      line: 40,
      color: fill,
      spacing: 0,
      spacingPercent: null,
      strikethrough: 0,
      transform: 0,
      style,
    });
    const first = run('红', 'Inter-Bold', 20, color(255, 0, 0), 'normal');
    const rich: SketchLayerNode = {
      id: 'rich',
      parentID: null,
      type: 'text',
      left: 0,
      top: 0,
      width: 120,
      height: 40,
      level: 0,
      children: [],
      font: {
        content: '红蓝',
        styles: [first, run('蓝', 'Inter-Regular', 14, color(0, 0, 255), 'italic')],
        font: first.font,
        size: first.size,
        line: 40,
        color: first.color as SketchColor,
        spacing: 0,
        spacingPercent: null,
        transform: 0,
      },
    };

    const document = buildVirtualDOM(rich);
    const el = document.artboardElement;
    expect(el.tagName).toBe('VIEW');
    expect(el.getAttribute('lid')).toBe('rich');
    expect(el.textContent).toBe('红蓝');
    expect(el.style.width).toBe('120px');
    expect(el.style.height).toBe('40px');
    expect(el.style.fontSize).toBe('20px');
    expect(el.style.color).toBe('#FF0000');
    expect(el.style.fontStyle).toBe('normal');

    const segments = Array.from(el.children) as LanhuElementView[];
    expect(segments.map((segment) => segment.tagName)).toEqual(['TEXT', 'TEXT']);
    expect(segments.map((segment) => segment.textContent)).toEqual(['红', '蓝']);
    expect(segments.map((segment) => segment.getAttribute('lid'))).toEqual([null, null]);
    expect(segments[0]?.style.color).toBe('#FF0000');
    expect(segments[0]?.style.fontSize).toBe('20px');
    expect(segments[1]?.style.color).toBe('#0000FF');
    expect(segments[1]?.style.fontSize).toBe('14px');
    expect(segments[1]?.style.fontStyle).toBe('italic');
    // run 节点只承载文本样式，没有图层级布局
    for (const segment of segments) {
      expect(segment.style.position).toBe('');
      expect(segment.layout).toBeUndefined();
      expect(segment.style.width).toBe('');
      expect(segment.style.height).toBe('');
      expect(segment.style.transform).toBe('');
    }

    const html = document.body.innerHTML;
    expect(html).toContain('>红</text>');
    expect(html).toContain('>蓝</text>');
  });

  it('富文本拆段：段元素显式输出 letter-spacing，避免继承父级首段字距', () => {
    const fill: SketchColor = { r: 255, g: 0, b: 0, a: 1, value: '#ff0000' };
    const run = (content: string, spacing: number): SketchTextStyle => ({
      content,
      font: 'Inter-Regular',
      size: 20,
      line: 40,
      color: fill,
      spacing,
      spacingPercent: null,
      strikethrough: 0,
      transform: 0,
      style: 'normal',
    });
    const first = run('红', 20);
    const rich: SketchLayerNode = {
      id: 'spaced',
      parentID: null,
      type: 'text',
      left: 0,
      top: 0,
      width: 120,
      height: 40,
      level: 0,
      children: [],
      font: {
        content: '红蓝',
        styles: [first, run('蓝', 0)],
        font: first.font,
        size: first.size,
        line: 40,
        color: fill,
        spacing: 20,
        spacingPercent: null,
        transform: 0,
      },
    };

    const el = buildVirtualDOM(rich).artboardElement;
    const segments = Array.from(el.children) as LanhuElementView[];
    expect(segments[0]?.style.letterSpacing).toBe('20px');
    expect(segments[1]?.style.letterSpacing).toBe('0px');
  });

  it('富文本拆段：run 无 content 时按 location/length 从整段文本切出', () => {
    const color = (r: number, g: number, b: number): SketchColor => ({
      r,
      g,
      b,
      a: 1,
      value: `#${[r, g, b].map((v) => v.toString(16)).join('')}`,
    });
    const runAt = (
      location: number,
      length: number,
      size: number,
      fill: SketchColor,
      style: string,
    ): SketchTextStyle => ({
      font: 'Inter-Regular',
      size,
      line: 40,
      color: fill,
      spacing: 0,
      spacingPercent: null,
      strikethrough: 0,
      transform: 0,
      style,
      location,
      length,
    });
    const red = color(255, 0, 0);
    const blue = color(0, 0, 255);
    const rich: SketchLayerNode = {
      id: 'ranged',
      parentID: null,
      type: 'text',
      left: 0,
      top: 0,
      width: 120,
      height: 40,
      level: 0,
      children: [],
      font: {
        content: '红蓝',
        styles: [runAt(0, 1, 20, red, 'normal'), runAt(1, 1, 14, blue, 'italic')],
        font: 'Inter-Regular',
        size: 20,
        line: 40,
        color: red,
        spacing: 0,
        spacingPercent: null,
        transform: 0,
      },
    };

    const el = buildVirtualDOM(rich).artboardElement;
    expect(el.textContent).toBe('红蓝');
    const segments = Array.from(el.children) as LanhuElementView[];
    expect(segments.map((segment) => segment.textContent)).toEqual(['红', '蓝']);
    expect(segments[1]?.style.color).toBe('#0000FF');
  });

  it('富文本拆段：run 内容与整段文本不一致时改用 location/length 切分', () => {
    const fill: SketchColor = { r: 255, g: 0, b: 0, a: 1, value: '#ff0000' };
    const duplicated = (location: number, size: number): SketchTextStyle => ({
      content: '红蓝',
      font: 'Inter-Regular',
      size,
      line: 40,
      color: fill,
      spacing: 0,
      spacingPercent: null,
      strikethrough: 0,
      transform: 0,
      style: 'normal',
      location,
      length: 1,
    });
    const rich: SketchLayerNode = {
      id: 'duplicated',
      parentID: null,
      type: 'text',
      left: 0,
      top: 0,
      width: 120,
      height: 40,
      level: 0,
      children: [],
      font: {
        content: '红蓝',
        styles: [duplicated(0, 20), duplicated(1, 14)],
        font: 'Inter-Regular',
        size: 20,
        line: 40,
        color: fill,
        spacing: 0,
        spacingPercent: null,
        transform: 0,
      },
    };

    const el = buildVirtualDOM(rich).artboardElement;
    expect(el.textContent).toBe('红蓝');
    const segments = Array.from(el.children) as LanhuElementView[];
    expect(segments.map((segment) => segment.textContent)).toEqual(['红', '蓝']);
    expect(segments[1]?.style.fontSize).toBe('14px');
  });

  it('富文本拆段：run 既无 content 也无区间时退回单元素整段文本', () => {
    const fill: SketchColor = { r: 255, g: 0, b: 0, a: 1, value: '#ff0000' };
    const bare = (size: number): SketchTextStyle => ({
      font: 'Inter-Regular',
      size,
      line: 40,
      color: fill,
      spacing: 0,
      spacingPercent: null,
      strikethrough: 0,
      transform: 0,
      style: 'normal',
    });
    const rich: SketchLayerNode = {
      id: 'bare',
      parentID: null,
      type: 'text',
      left: 0,
      top: 0,
      width: 120,
      height: 40,
      level: 0,
      children: [],
      font: {
        content: '红蓝',
        styles: [bare(20), bare(14)],
        font: 'Inter-Regular',
        size: 20,
        line: 40,
        color: fill,
        spacing: 0,
        spacingPercent: null,
        transform: 0,
      },
    };

    const el = buildVirtualDOM(rich).artboardElement;
    expect(el.children.length).toBe(1);
    expect(el.children[0]?.tagName).toBe('TEXT');
    expect(el.textContent).toBe('红蓝');
  });

  it('layout：根画板为 relative 包含块，子层相对父级解算全局坐标', () => {
    expect(root.layout).toEqual({ position: 'relative' });

    const findEl = (el: LanhuElementView, node: SketchLayerNode): LanhuElementView | null => {
      if (el.info?.id === node.id) return el;
      for (const child of Array.from(el.children) as LanhuElementView[]) {
        const found = findEl(child, node);
        if (found) return found;
      }
      return null;
    };

    // 取坐标非零的非画板父层，确保验证的是相对父级而非相对画板原点
    const parent = flattenLayerTree(sourceTree).find(
      (node) => node.level > 0 && node.children.length > 0 && (node.left ?? 0) !== 0,
    );
    if (!parent) throw new Error('fixture 中缺少坐标非零的父层');
    const child = parent.children[0];
    if (!child) throw new Error('父层没有子层');
    const parentEl = findEl(root, parent);
    const childEl = findEl(root, child);
    if (!parentEl || !childEl) throw new Error('层树节点未映射到虚拟元素');

    const expected = {
      position: 'absolute',
      left: (child.left ?? 0) - (parent.left ?? 0),
      top: (child.top ?? 0) - (parent.top ?? 0),
    } as const;
    expect(childEl.layout).toEqual(expected);
    expect(childEl.getAttribute('position-x')).toBe(String(Math.round(expected.left)));
    expect(childEl.getAttribute('position-y')).toBe(String(Math.round(expected.top)));
    expect(childEl.style.position).toBe('');
    expect(childEl.style.transform).toBe('');
  });

  it('position-x / position-y 为相对父级的整数偏移', () => {
    const tree: SketchLayerNode = {
      id: 'parent',
      parentID: null,
      type: 'frame',
      left: 10.4,
      top: 20.5,
      width: 100,
      height: 50,
      level: 0,
      children: [
        {
          id: 'child',
          parentID: 'parent',
          type: 'shape',
          left: 20.4,
          top: 33.6,
          width: 20,
          height: 10,
          level: 1,
          children: [],
        },
      ],
    };
    const child = buildVirtualDOM(tree).artboardElement.children[0] as LanhuElementView;
    expect(child.getAttribute('position-x')).toBe('10');
    expect(child.getAttribute('position-y')).toBe('13');
  });

  it('getBoundingClientRect 返回画板坐标系中的图层包围盒', () => {
    expect(root.getBoundingClientRect().toJSON()).toEqual({
      x: sourceTree.left ?? 0,
      y: sourceTree.top ?? 0,
      width: sourceTree.width ?? 0,
      height: sourceTree.height ?? 0,
      left: sourceTree.left ?? 0,
      top: sourceTree.top ?? 0,
      right: (sourceTree.left ?? 0) + (sourceTree.width ?? 0),
      bottom: (sourceTree.top ?? 0) + (sourceTree.height ?? 0),
    });

    const target = flattenLayerTree(sourceTree).find((node) => (node.width ?? 0) > 0);
    if (!target) throw new Error('fixture 中缺少有尺寸的图层');
    const el = [
      root,
      ...(Array.from(root.querySelectorAll('view,text')) as LanhuElementView[]),
    ].find((item) => item.info?.id === target.id);
    if (!el) throw new Error('层树节点未映射到虚拟元素');
    expect(el.getBoundingClientRect().toJSON()).toEqual({
      x: target.left ?? 0,
      y: target.top ?? 0,
      width: target.width ?? 0,
      height: target.height ?? 0,
      left: target.left ?? 0,
      top: target.top ?? 0,
      right: (target.left ?? 0) + (target.width ?? 0),
      bottom: (target.top ?? 0) + (target.height ?? 0),
    });
  });

  it('getBoundingClientRect 不暴露给富文本 run', () => {
    const style: SketchTextStyle = {
      content: '红',
      font: 'Inter-Regular',
      size: 20,
      line: 40,
      color: { r: 255, g: 0, b: 0, a: 1, value: '#ff0000' },
      spacing: 0,
      spacingPercent: null,
      strikethrough: 0,
      transform: 0,
      style: 'normal',
    };
    const rich: SketchLayerNode = {
      id: 'rect-run',
      parentID: null,
      type: 'text',
      left: 8,
      top: 12,
      width: 24,
      height: 32,
      level: 0,
      children: [],
      font: {
        content: '红蓝',
        styles: [style, { ...style, content: '蓝' }],
        font: style.font,
        size: style.size,
        line: style.line,
        color: style.color as SketchColor,
        spacing: 0,
        spacingPercent: null,
        transform: 0,
      },
    };
    const segment = Array.from(
      buildVirtualDOM(rich).artboardElement.children,
    )[0] as LanhuElementView;
    expect(segment.info).toBeUndefined();
    expect(segment.layout).toBeUndefined();
  });

  it('elementFromPoint 按画板坐标命中第 N 层元素', () => {
    const tree: SketchLayerNode = {
      id: 'hit-root',
      parentID: null,
      type: 'frame',
      left: 0,
      top: 0,
      width: 120,
      height: 120,
      level: 0,
      children: [
        {
          id: 'behind',
          parentID: 'hit-root',
          type: 'shape',
          left: 0,
          top: 0,
          width: 50,
          height: 50,
          level: 1,
          children: [],
        },
        {
          id: 'group',
          parentID: 'hit-root',
          type: 'frame',
          left: 20,
          top: 20,
          width: 25,
          height: 25,
          level: 1,
          children: [
            {
              id: 'target',
              parentID: 'group',
              type: 'shape',
              left: 25,
              top: 25,
              width: 10,
              height: 10,
              level: 2,
              children: [],
            },
            {
              id: 'overflow',
              parentID: 'group',
              type: 'shape',
              left: 45,
              top: 45,
              width: 20,
              height: 20,
              level: 2,
              children: [],
            },
          ],
        },
        {
          id: 'overlay',
          parentID: 'hit-root',
          type: 'shape',
          left: 25,
          top: 25,
          width: 4,
          height: 4,
          level: 1,
          children: [],
        },
      ],
    };
    const document = buildVirtualDOM(tree);

    expect(hitLayerId(elementFromPoint(document, 10, 10))).toBe('behind');
    expect(hitLayerId(elementFromPoint(document, 10, 10, 2))).toBe('hit-root');
    expect(elementFromPoint(document, 10, 10, 3)).toBeNull();

    expect(hitLayerId(elementFromPoint(document, 32, 32))).toBe('target');
    expect(hitLayerId(elementFromPoint(document, 32, 32, 2))).toBe('group');
    expect(hitLayerId(elementFromPoint(document, 32, 32, 3))).toBe('behind');

    expect(hitLayerId(elementFromPoint(document, 26, 26))).toBe('overlay');
    expect(hitLayerId(elementFromPoint(document, 26, 26, 2))).toBe('target');

    // 命中越界子元素时，父级矩形不包含该点，因此不能因祖先关系被返回
    expect(hitLayerId(elementFromPoint(document, 50, 50))).toBe('overflow');
    expect(hitLayerId(elementFromPoint(document, 50, 50, 2))).toBe('behind');
    expect(hitLayerId(elementFromPoint(document, 50, 50, 3))).toBe('hit-root');

    expect(elementFromPoint(document, Number.NaN, 0)).toBeNull();
    expect(elementFromPoint(document, 0, 0, 0)).toBeNull();
    expect(elementFromPoint(document, 200, 200)).toBeNull();
  });

  it('elementFromPoint 不命中文本内容，返回外层文本图层', () => {
    const tree: SketchLayerNode = {
      id: 'text-hit-root',
      parentID: null,
      type: 'frame',
      left: 0,
      top: 0,
      width: 80,
      height: 80,
      level: 0,
      children: [
        {
          id: 'text-layer',
          parentID: 'text-hit-root',
          type: 'text',
          left: 20,
          top: 20,
          width: 40,
          height: 20,
          level: 1,
          children: [],
          font: {
            content: '标题',
            color: { r: 0, g: 0, b: 0, a: 1, value: '#000000' },
            styles: [],
            size: 12,
            spacing: 0,
            spacingPercent: null,
            transform: 0,
          },
        },
      ],
    };
    const document = buildVirtualDOM(tree);

    expect(elementFromPoint(document, 30, 30)).toBeInstanceOf(LanhuElementView);
    expect(hitLayerId(elementFromPoint(document, 30, 30))).toBe('text-layer');
    expect(hitLayerId(elementFromPoint(document, 30, 30, 2))).toBe('text-hit-root');
    expect(elementFromPoint(document, 30, 30, 3)).toBeNull();
  });

  it('elementsFromPoint 一次返回完整命中栈，从最上层到最下层', () => {
    const tree: SketchLayerNode = {
      id: 'hit-root',
      parentID: null,
      type: 'frame',
      left: 0,
      top: 0,
      width: 120,
      height: 120,
      level: 0,
      children: [
        {
          id: 'behind',
          parentID: 'hit-root',
          type: 'shape',
          left: 0,
          top: 0,
          width: 50,
          height: 50,
          level: 1,
          children: [],
        },
        {
          id: 'group',
          parentID: 'hit-root',
          type: 'frame',
          left: 20,
          top: 20,
          width: 25,
          height: 25,
          level: 1,
          children: [
            {
              id: 'target',
              parentID: 'group',
              type: 'shape',
              left: 25,
              top: 25,
              width: 10,
              height: 10,
              level: 2,
              children: [],
            },
          ],
        },
      ],
    };
    const document = buildVirtualDOM(tree);

    expect(elementsFromPoint(document, 32, 32).map((el) => el.info.id)).toEqual([
      'target',
      'group',
      'behind',
      'hit-root',
    ]);
    // 坐标非法或画板外没有命中时返回空数组，而不是 null
    expect(elementsFromPoint(document, Number.NaN, 0)).toEqual([]);
    expect(elementsFromPoint(document, 200, 200)).toEqual([]);
  });

  it('view 的 lid/name/type/slice/rect getter 与 toJSON 输出统一结构', () => {
    const tree: SketchLayerNode = {
      id: 'demo-board',
      parentID: null,
      type: 'frame',
      name: '示例画板',
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      level: 0,
      children: [
        {
          id: 'gear',
          parentID: 'demo-board',
          type: 'shape',
          name: '设置图标',
          left: 10,
          top: 20,
          width: 16,
          height: 16,
          level: 1,
          children: [],
          image: {
            isNew: true,
            imageUrl: 'https://example.test/gear.png',
            svgUrl: 'https://example.test/gear.svg',
          },
        },
        {
          id: 'avatar',
          parentID: 'demo-board',
          type: 'slice',
          name: '头像',
          left: 40,
          top: 20,
          width: 16,
          height: 16,
          level: 1,
          children: [],
          image: { isNew: true, imageUrl: 'https://example.test/avatar.png' },
        },
      ],
    };
    const root = buildVirtualDOM(tree).artboardElement;
    const gear = root.querySelector('[lid="gear"]') as LanhuElementView;

    expect(gear.lid).toBe('gear');
    expect(gear.name).toBe('设置图标');
    expect(gear.type).toBe('shape');
    expect(gear.slice).toBe('png svg');
    expect(gear.rect).toEqual({ x: 10, y: 20, width: 16, height: 16 });
    expect(gear.toJSON()).toEqual({
      lid: 'gear',
      name: '设置图标',
      type: 'shape',
      rect: { x: 10, y: 20, width: 16, height: 16 },
      slice: 'png svg',
    });
    expect(root.querySelectorAll('[name="设置图标"]')).toHaveLength(1);
    expect(root.querySelectorAll('[name*="设置"]')).toHaveLength(1);
    expect(root.querySelectorAll('[slice]')).toHaveLength(2);
    expect(root.querySelectorAll('[slice~="svg"]')).toHaveLength(1);
    expect(root.querySelectorAll('[slice~="png"]')).toHaveLength(2);
    // [slice="svg"] 只匹配单格式，png svg 的图层不会命中
    expect(root.querySelectorAll('[slice="svg"]')).toHaveLength(0);
  });

  it('name 属性按源图层名写入，缺失时不写，并在 HTML 中正确转义引号', () => {
    const named: SketchLayerNode = {
      id: 'named',
      parentID: null,
      type: 'frame',
      name: 'A "quoted" name',
      width: 10,
      height: 10,
      level: 0,
      children: [],
    };
    const unnamed: SketchLayerNode = {
      id: 'unnamed',
      parentID: null,
      type: 'frame',
      width: 10,
      height: 10,
      level: 0,
      children: [],
    };

    const namedRoot = buildVirtualDOM(named).artboardElement;
    expect(namedRoot.getAttribute('name')).toBe('A "quoted" name');
    expect(namedRoot.outerHTML).toContain('name="A &quot;quoted&quot; name"');

    const unnamedRoot = buildVirtualDOM(unnamed).artboardElement;
    expect(unnamedRoot.hasAttribute('name')).toBe(false);
  });

  it('findByText 默认子串匹配、大小写敏感，只命中文本图层', () => {
    const tree: SketchLayerNode = {
      id: 'text-root',
      parentID: null,
      type: 'frame',
      name: '文本画板',
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      level: 0,
      children: [
        {
          id: 'title',
          parentID: 'text-root',
          type: 'text',
          name: '标题',
          left: 0,
          top: 0,
          width: 100,
          height: 20,
          level: 1,
          children: [],
          font: {
            content: '设置 Settings',
            color: { r: 0, g: 0, b: 0, a: 1, value: '#000000' },
            styles: [],
            size: 12,
            spacing: 0,
            spacingPercent: null,
            transform: 0,
          },
        },
        {
          id: 'exact',
          parentID: 'text-root',
          type: 'text',
          name: '精确标题',
          left: 0,
          top: 30,
          width: 100,
          height: 20,
          level: 1,
          children: [],
          font: {
            content: '设置',
            color: { r: 0, g: 0, b: 0, a: 1, value: '#000000' },
            styles: [],
            size: 12,
            spacing: 0,
            spacingPercent: null,
            transform: 0,
          },
        },
      ],
    };
    const document = buildVirtualDOM(tree);
    const root = document.artboardElement;

    expect(document.findByText('设置').map((el) => el.info.id)).toEqual(['title', 'exact']);
    expect(document.findByText('设置', { exact: true }).map((el) => el.info.id)).toEqual(['exact']);
    expect(document.findByText('settings')).toEqual([]);
    expect(document.findByText('Settings').map((el) => el.info.id)).toEqual(['title']);
    expect(document.findByText('')).toEqual([]);
    // 祖先 frame 的 textContent 也包含“设置”，但它不是 text 图层，不应命中
    expect(document.findByText('设置').some((el) => el.info.id === 'text-root')).toBe(false);

    // 元素级 findByText 只查后代，不包含自身；根 frame 仍能查到两个文本子层
    expect(root.findByText('设置').map((el) => el.info.id)).toEqual(['title', 'exact']);
    const title = root.querySelector('[lid="title"]') as LanhuElementView;
    expect(title.findByText('设置')).toEqual([]);
  });

  it('构建结果直接输出完整 HTML（含构建时的内联样式）', () => {
    const html = buildVirtualDOM(sourceTree).body.innerHTML;
    expect(html).toMatch(/^<view[^>]*style="width: \d+px/);
    expect(html).toContain(`lid="${sourceTree.id}"`);
    expect(html).toContain('style=');
    // 同一输入两次构建输出一致，且所有层元素都带 style
    expect(html).toBe(buildVirtualDOM(sourceTree).body.innerHTML);
    const elements = [
      ...(Array.from(
        buildVirtualDOM(sourceTree).artboardElement.querySelectorAll('view'),
      ) as LanhuElementView[]),
    ];
    expect(elements.length).toBeGreaterThan(0);
    for (const el of elements) expect(el.hasAttribute('style')).toBe(true);
  });
});
