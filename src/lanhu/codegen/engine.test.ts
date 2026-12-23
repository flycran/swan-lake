import { describe, expect, it } from 'vitest';
import { generateDesignCode } from './engine';
import type { CodeMetadataNode } from './model';

const node = ({ style, props, ...partial }: Partial<CodeMetadataNode>): CodeMetadataNode => ({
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
  props: { className: 'node', style, ...props },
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
        { tag: 'span', className: 'lanhu-2-602' },
        { tag: 'img', className: 'lanhu-2-603' },
      ],
    });
    expect(result.styles).toEqual([
      {
        selector: '.lanhu-root',
        declarations: { 'background-color': 'rgba(0,0,0,1)', 'z-index': '1' },
      },
      {
        selector: '.lanhu-2-602',
        declarations: { 'font-size': '13px' },
      },
      {
        selector: '.lanhu-2-603',
        declarations: { width: '35px', height: '32px' },
      },
    ]);
    expect(result.html).not.toContain('style=');
    expect(result.html).toContain('标题&nbsp;A<br/>B');
    expect(result.html).toContain('src="https://example.com/icon.png"');
    expect(result.css).toContain('.lanhu-root {');
  });

  it('inline 格式把样式规则写回结构，但不修改样式层', () => {
    const metadata = node({
      layerId: 'root',
      style: { width: 100, height: 20 },
      children: [],
    });

    const result = generateDesignCode(metadata, { format: 'inline' });

    expect(result.html).toBe('<div style="width: 100px; height: 20px"></div>');
    expect(result.html).not.toContain('class=');
    expect(result.css).toBeUndefined();
    expect(result.styles).toEqual([
      {
        selector: '.lanhu-root',
        declarations: { width: '100px', height: '20px' },
      },
    ]);
  });

  it('tailwind 格式使用精确工具类，不保留 CSS 规则和旧 class', () => {
    const metadata = node({
      layerId: 'root',
      type: 'lanhupage',
      props: {
        className: 'page',
        style: {
          width: 37,
          height: 19,
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: '#ef4444',
        },
      },
      children: [
        node({
          layerId: 'title',
          type: 'lanhutext',
          props: {
            className: 'title',
            style: { fontSize: 13, lineHeight: 145, color: '#123456' },
            text: '标题',
          },
        }),
      ],
    });

    const result = generateDesignCode(metadata, { format: 'tailwind' });

    expect(result.css).toBeUndefined();
    expect(result.structure.className).toBe('lanhu-root');
    expect(result.html).not.toContain('lanhu-');
    expect(result.html).not.toContain('style=');
    expect(result.html).toContain('flex');
    expect(result.html).toContain('flex-col');
    expect(result.html).toContain('w-[37px]');
    expect(result.html).toContain('h-[19px]');
    expect(result.html).toContain('bg-[#ef4444]');
    expect(result.html).toContain('text-[#123456]');
    expect(result.html).toContain('text-[13px]');
    expect(result.html).toContain('leading-[145%]');
  });

  it('映射 justify-content 枚举和字体族', () => {
    const metadata = node({
      layerId: 'root',
      children: [
        node({ layerId: 'center', style: { justifyContent: 'flex-center' } }),
        node({ layerId: 'left', style: { justifyContent: 'flex-left' } }),
        node({ layerId: 'right', style: { justifyContent: 'flex-right' } }),
        node({ layerId: 'generic', style: { fontFamily: 'sans-serif' } }),
        node({ layerId: 'quoted', style: { fontFamily: '"PingFang SC"' } }),
        node({ layerId: 'plain', style: { fontFamily: 'PingFang SC' } }),
      ],
    });

    const result = generateDesignCode(metadata, { format: 'css' });

    expect(result.styles).toEqual([
      { selector: '.lanhu-center', declarations: { 'justify-content': 'center' } },
      { selector: '.lanhu-left', declarations: { 'justify-content': 'flex-start' } },
      { selector: '.lanhu-right', declarations: { 'justify-content': 'flex-end' } },
      { selector: '.lanhu-generic', declarations: { 'font-family': 'sans-serif' } },
      { selector: '.lanhu-quoted', declarations: { 'font-family': '"PingFang SC"' } },
      {
        selector: '.lanhu-plain',
        declarations: { 'font-family': "'PingFang SC', sans-serif" },
      },
    ]);
  });

  it('保留非保留字段的字符串属性并转义属性值', () => {
    const metadata = node({ layerId: 'root', children: [] });
    Object.assign(metadata.props, { title: '页"面', 'data-role': 'page' });

    const result = generateDesignCode(metadata, { format: 'css' });

    expect(result.html).toContain('title="页&quot;面"');
    expect(result.html).toContain('data-role="page"');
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
