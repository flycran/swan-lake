import { describe, expect, it } from 'vitest';
import { generateDesignCode } from './engine';
import type { CodeMetadataNode } from './model';

const node = (partial: Partial<CodeMetadataNode>): CodeMetadataNode => ({
  style: {},
  rowDims: { left: 0, top: 0, width: 0, height: 0 },
  eleName: 'node',
  id: 'node',
  layerId: 'node',
  type: 'lanhublock',
  data: { value: '' },
  uiType: '',
  uiTypeProb: {},
  componentName: 'lanhublock',
  props: { className: 'node' },
  children: [],
  ...partial,
});

describe('generateDesignCode', () => {
  it('css 格式保持结构和样式分层', () => {
    const metadata = node({
      layerId: 'root',
      style: { backgroundColor: 'rgba(0,0,0,1)', zIndex: 1 },
      alignJustify: { justifyContent: 'space-between' },
      props: { className: 'page' },
      children: [
        node({
          layerId: '2:602',
          type: 'lanhutext',
          style: { fontSize: 13 },
          props: { className: 'title', text: '标题&nbsp;A<br/>B' },
        }),
        node({
          layerId: '2:603',
          type: 'lanhuimage',
          style: { width: 35, height: 32 },
          props: { className: 'icon', src: 'https://example.com/icon.png' },
        }),
      ],
    });

    const result = generateDesignCode(metadata, { format: 'css' });

    expect(result.structure).toMatchObject({
      tag: 'div',
      className: 'lanhu-root',
      children: [
        { tag: 'p', className: 'lanhu-2-602' },
        { tag: 'img', className: 'lanhu-2-603' },
      ],
    });
    expect(result.styles).toEqual([
      {
        selector: '.lanhu-root',
        declarations: {
          margin: '0',
          'box-sizing': 'border-box',
          display: 'flex',
          'background-color': 'rgba(0,0,0,1)',
          'justify-content': 'space-between',
        },
      },
      {
        selector: '.lanhu-2-602',
        declarations: { margin: '0', 'box-sizing': 'border-box', 'font-size': '13px' },
      },
      {
        selector: '.lanhu-2-603',
        declarations: {
          margin: '0',
          'box-sizing': 'border-box',
          display: 'block',
          width: '35px',
          height: '32px',
        },
      },
    ]);
    expect(result.html).not.toContain('style=');
    expect(result.html).toContain('标题&nbsp;A<br/>B');
    expect(result.html).toContain('src="https://example.com/icon.png"');
    expect(result.css).toContain('.lanhu-root {');
    expect(result.css).toContain('display: flex;');
    expect(result.css).toContain('justify-content: space-between;');
  });

  it('inline 格式把样式规则写回结构，但不修改样式层', () => {
    const metadata = node({
      layerId: 'root',
      style: { width: 100, height: 20 },
      children: [],
    });

    const result = generateDesignCode(metadata, { format: 'inline' });

    expect(result.html).toBe(
      '<div class="lanhu-root" style="margin: 0; box-sizing: border-box; width: 100px; height: 20px"></div>',
    );
    expect(result.css).toBeUndefined();
    expect(result.styles).toEqual([
      {
        selector: '.lanhu-root',
        declarations: { margin: '0', 'box-sizing': 'border-box', width: '100px', height: '20px' },
      },
    ]);
  });

  it('layerId 重复时生成唯一 class，避免样式互相覆盖', () => {
    const metadata = node({
      layerId: 'same',
      style: { width: 10 },
      children: [node({ layerId: 'same', style: { width: 20 }, children: [] })],
    });

    const result = generateDesignCode(metadata, { format: 'css' });

    expect(result.styles.map((rule) => rule.selector)).toEqual(['.lanhu-same', '.lanhu-same-2']);
  });
});
