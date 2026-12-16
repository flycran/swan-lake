import { describe, expect, it } from 'vitest';
import { toolWrap } from '../../tool-result';
import type { SketchColor } from '../design/model';
import type { SketchLayerNode } from '../design/tree';
import { runScript } from './runtime';
import { tokenFormatters } from './style';
import { collectTokenVariables } from './tokens';
import { buildVirtualDOM, type LanhuDocument, type LanhuElement } from './vdom';

const color = (value: string, swatchName?: string): SketchColor => {
  const hex = value.replace('#', '');
  return {
    r: Number.parseInt(hex.slice(0, 2), 16),
    g: Number.parseInt(hex.slice(2, 4), 16),
    b: Number.parseInt(hex.slice(4, 6), 16),
    a: 1,
    value,
    ...(swatchName === undefined ? {} : { swatchName }),
  };
};

const tree: SketchLayerNode = {
  id: 'root',
  parentID: null,
  type: 'frame',
  width: 320,
  height: 200,
  level: 0,
  children: [
    {
      id: 'child',
      parentID: 'root',
      type: 'shape',
      left: 10,
      top: 20,
      width: 100,
      height: 40,
      opacity: '50',
      level: 1,
      radius: [4, 4, 8, 8],
      _varWidthName: 'size/w',
      _varHeightName: 'size/h',
      _varOpacityName: 'opacity/half',
      _varCornerName: 'radius/tl radius/tr radius/br radius/bl',
      _varBorderLeftName: 'border/width',
      fills: [
        {
          type: 'color',
          color: color('#182337', 'brand/ink'),
          _varColorName: 'text/primary',
        },
      ],
      borders: [
        {
          type: 'color',
          thickness: 1,
          color: color('#E4E7ED'),
          _varColorName: 'border/base',
        },
      ],
      shadow: [
        {
          type: '外阴影',
          color: color('#000000'),
          offsetX: 0,
          offsetY: 2,
          blurRadius: 4,
          spread: 0,
          _varColorName: 'shadow/color',
          _varShadowXName: 'shadow/x',
          _varShadowYName: 'shadow/y',
          _varShadowBlurName: 'shadow/blur',
          _varShadowSpreadName: 'shadow/spread',
        },
      ],
      children: [
        {
          id: 'nested',
          parentID: 'child',
          type: 'shape',
          width: 10,
          height: 10,
          level: 2,
          _varWidthName: 'nested/w',
          children: [],
        },
      ],
    },
  ],
};

describe('CSS 变量模式', () => {
  it('递归收集整棵层树的 token', () => {
    expect(collectTokenVariables(tree, tokenFormatters())).toEqual({
      '--size-w': '100px',
      '--size-h': '40px',
      '--opacity-half': '0.5',
      '--radius-tl': '4px',
      '--radius-tr': '4px',
      '--radius-br': '8px',
      '--radius-bl': '8px',
      '--border-width': '1px',
      '--text-primary': '#182337',
      '--brand-ink': '#182337',
      '--border-base': '#E4E7ED',
      '--shadow-color': '#000000',
      '--shadow-x': '0px',
      '--shadow-y': '2px',
      '--shadow-blur': '4px',
      '--shadow-spread': '0px',
      '--nested-w': '10px',
    });
  });

  it('对象形态 blur（Sketch 直通）在 CSS 变量模式下可收集并渲染', () => {
    const blurTree: SketchLayerNode = {
      id: 'card',
      parentID: null,
      type: 'shape',
      width: 120,
      height: 80,
      level: 0,
      children: [],
      blur: { radius: 6, blurType: 3, swatchName: 'effect/blur' },
    };

    expect(collectTokenVariables(blurTree, tokenFormatters())).toEqual({
      '--effect-blur': 'blur(6px)',
    });

    const document = buildVirtualDOM(blurTree, { cssVars: true });
    const root = document.artboardElement;
    expect(document.body.innerHTML).toContain('--effect-blur: blur(6px);');
    expect(root.getAttribute('style')).toContain('backdrop-filter: var(--effect-blur);');
  });

  it('样式值改写为 var(--token)，变量声明只出现在开头的 style 标签', () => {
    const document = buildVirtualDOM(tree, { cssVars: true });
    const root = document.artboardElement;
    const html = document.body.innerHTML;

    expect(html.startsWith('<style>\n:root {')).toBe(true);
    expect(html).toContain('  --size-w: 100px;');
    expect(html).toContain('</style><view');

    // style 是文档里的真实节点，和画板根元素并列
    expect(document.querySelectorAll('style')).toHaveLength(1);
    expect(document.querySelector('style')?.textContent).toContain('--size-w: 100px;');

    const child = root.querySelector('[lid="child"]') as LanhuElement;
    if (!child) throw new Error('child 未映射到虚拟元素');
    const style = child.getAttribute('style') ?? '';
    expect(style).toContain('width: var(--size-w);');
    expect(style).toContain('height: var(--size-h);');
    expect(style).toContain('opacity: var(--opacity-half);');
    expect(style).toContain(
      'border-radius: var(--radius-tl) var(--radius-tr) var(--radius-br) var(--radius-bl);',
    );
    expect(style).toContain('background: var(--text-primary);');
    expect(style).toContain('border: var(--border-width) solid var(--border-base);');
    expect(style).toContain(
      'box-shadow: var(--shadow-x) var(--shadow-y) var(--shadow-blur) var(--shadow-spread) var(--shadow-color);',
    );
    // 变量声明已移到全局样式表，元素内不再重复
    expect(style).not.toMatch(/--[\w-]+:/);

    const nested = root.querySelector('[lid="nested"]') as LanhuElement;
    expect(nested?.getAttribute('style')).toContain('width: var(--nested-w);');
  });

  it('文本 token 应用到字号、行高、字距与颜色', () => {
    const textTree: SketchLayerNode = {
      id: 'text',
      parentID: null,
      type: 'text',
      width: 120,
      height: 40,
      level: 0,
      children: [],
      font: {
        color: color('#182337', 'text/default'),
        content: '标题',
        styles: [],
        size: 13,
        line: 20,
        spacing: 2,
        spacingPercent: null,
        transform: 0,
        _varColorName: 'text/color',
        _varFontSizeName: 'font/size',
        _varLineHeightName: 'font/line',
        _varLetterSpacingName: 'font/letter-spacing',
      },
    };
    const variables = collectTokenVariables(textTree, tokenFormatters());
    const document = buildVirtualDOM(textTree, { cssVars: true });
    const html = document.body.innerHTML;

    expect(variables).toMatchObject({
      '--text-color': '#182337',
      '--text-default': '#182337',
      '--font-size': '13px',
      '--font-line': '20px',
      '--font-letter-spacing': '2px',
    });
    expect(html).toContain('font-size: var(--font-size);');
    expect(html).toContain('line-height: var(--font-line);');
    expect(html).toContain('letter-spacing: var(--font-letter-spacing);');
    expect(html).toContain('color: var(--text-color);');
  });

  it('构建时把 token 样式挂到文档 body 首位，并暴露为 document.styleElement', () => {
    const doc = buildVirtualDOM(tree, { cssVars: true });
    const root = doc.artboardElement;
    expect(doc.body.firstElementChild?.tagName).toBe('STYLE');
    expect(doc.body.lastElementChild).toBe(root);
    expect(doc.styleElement).toBe(doc.querySelector('style'));
    expect(doc.styleElement?.textContent).toContain('--size-w: 100px;');
  });

  it('运行时可从 document.styleElement 读取 token 样式', async () => {
    const document = buildVirtualDOM(tree, { cssVars: true });
    const wrapped = toolWrap(async () => {
      await runScript(
        document,
        `
        const style = document.styleElement;
        const token = style?.sheet?.cssRules[0].style.getPropertyValue('--size-w');
        console.log(style?.textContent ?? null, token, String(root.children[0].style.width));
        `,
      );
    });
    const result = (await wrapped(undefined, undefined)) as {
      content: Array<{ type: string; text?: string }>;
    };
    const text = result.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('\n');
    expect(text).toContain('--size-w: 100px;');
    expect(text).toContain('100px');
    expect(text).toContain('var(--size-w)');
  });

  it('默认模式保持原有内联 token 声明', () => {
    const document = buildVirtualDOM(tree);
    const html = document.body.innerHTML;
    expect(html).toContain('--size-w: 100px;');
    expect(html).not.toContain('var(--size-w)');
    expect(html).not.toContain('<style>');
    expect(document.styleElement).toBeUndefined();
  });
});
