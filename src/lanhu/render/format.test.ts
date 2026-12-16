import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import type { SketchColor, SketchTextStyle } from '../design/model';
import type { SketchLayerNode } from '../design/tree';
import { formatHtml } from './format';
import { buildVirtualDOM } from './vdom';

const fill = (value: string): SketchColor => ({
  r: 255,
  g: 0,
  b: 0,
  a: 1,
  value,
});

const run = (content: string, size: number): SketchTextStyle => ({
  content,
  font: 'Inter-Regular',
  size,
  line: 40,
  color: fill('#ff0000'),
  spacing: 0,
  spacingPercent: null,
  strikethrough: 0,
  transform: 0,
  style: 'normal',
});

const tree: SketchLayerNode = {
  id: 'root',
  parentID: null,
  type: 'frame',
  width: 200,
  height: 100,
  level: 0,
  children: [
    {
      id: 'child',
      parentID: 'root',
      type: 'shape',
      left: 10,
      top: 10,
      width: 50,
      height: 20,
      level: 1,
      children: [
        {
          id: 'nested',
          parentID: 'child',
          type: 'shape',
          left: 2,
          top: 3,
          width: 5,
          height: 5,
          level: 2,
          children: [],
        },
      ],
    },
    {
      id: 'rich',
      parentID: 'root',
      type: 'text',
      left: 0,
      top: 0,
      width: 120,
      height: 40,
      level: 1,
      children: [],
      font: {
        content: '红蓝',
        styles: [run('红', 20), run('蓝', 14)],
        font: 'Inter-Regular',
        size: 20,
        line: 40,
        color: fill('#ff0000'),
        spacing: 0,
        spacingPercent: null,
        transform: 0,
      },
    },
  ],
};

/** 收集元素，用于比较格式化前后的结构 */
function elements(root: ParentNode): Element[] {
  return Array.from(root.querySelectorAll('view,text'));
}

describe('formatHtml', () => {
  it('块级元素按 2 空格缩进换行', () => {
    const document = buildVirtualDOM(tree);
    const formatted = formatHtml(document.body);

    expect(formatted).toContain('<view');
    expect(formatted).toContain('\n  <view');
    expect(formatted).toContain('\n    <view');
    expect(formatted).toMatch(/^<view[^>]*>\n {2}<view/);
    expect(formatted).toMatch(/\n {2}<view[^>]*><text[^>]*>/);
  });

  it('text 元素整体内联，富文本段之间不插入空白', () => {
    const document = buildVirtualDOM(tree);
    const formatted = formatHtml(document.body);

    // 两个文本段紧挨着输出在同一行，格式化不改变 textContent
    expect(formatted).toMatch(/<text[^>]*>红<\/text><text[^>]*>蓝<\/text><\/view>/);
    expect(formatted).not.toContain('红\n');

    const original = document.artboardElement.querySelector('[lid="rich"]');
    const reparsed = parseHTML(`<!DOCTYPE html><html><body>${formatted}</body></html>`).document;
    expect(reparsed.querySelector('[lid="rich"]')?.textContent).toBe(original?.textContent);
  });

  it('保留原始文本元素（style/pre）内部空白与样式属性原值', () => {
    const { document } = parseHTML(
      '<!DOCTYPE html><html><head></head><body><style>\n:root {\n  --a: 1px;\n}</style><pre>  a\n b </pre><view style="background-image: url(https://x.test/a.png?a=1&b=2); width: 10px;"></view></body></html>',
    );

    const formatted = formatHtml(document.body);

    expect(formatted).toBe(
      [
        '<style>',
        ':root {',
        '  --a: 1px;',
        '}</style>',
        '<pre>  a\n b </pre>',
        '<view style="background-image: url(https://x.test/a.png?a=1&b=2); width: 10px;"></view>',
      ].join('\n'),
    );
  });
});
