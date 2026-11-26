import { describe, expect, it } from 'vitest';
import figmaJson from '../../../mocks/figma_json.json';
import { convertDesignSource } from '../design-convert';
import { buildLayerTree, flattenLayerTree } from '../design-tree';
import { convertNodeStyle } from '../sketch-style';
import { buildVirtualDOM, type LanhuElement, serialize } from './vdom';

/** mock 管线：figma 源 → 归一化 → 层树 */
const sourceTree = buildLayerTree(convertDesignSource(figmaJson, 'd2c-figma'));

describe('虚拟 DOM 层', () => {
  const root = buildVirtualDOM(sourceTree);

  it('画板根映射为 view 且携带 lid', () => {
    expect(root.tagName).toBe('VIEW');
    expect(root.getAttribute('lid')).toBe(sourceTree.id);
  });

  it('标签映射与层树 DFS 先序一一对应：text → <text>，其余 → <view>', () => {
    const flat = flattenLayerTree(sourceTree);
    const nodes = [root, ...root.querySelectorAll<LanhuElement>('view,text')];
    expect(nodes.length).toBe(flat.length);
    nodes.forEach((el, i) => {
      const node = flat[i];
      if (!node) throw new Error(`层树先序缺失：index ${i}`);
      expect(el.data).toBe(node);
      expect(el.tagName).toBe(node.type === 'text' ? 'TEXT' : 'VIEW');
    });
  });

  it('text 节点带文本内容', () => {
    const texts = [...root.querySelectorAll<LanhuElement>('text')];
    expect(texts.length).toBeGreaterThan(0);
    for (const el of texts) {
      expect(el.textContent).toBe(el.data?.font?.content ?? '');
    }
  });

  it('懒样式：构建不写 style 属性，css 与 convertNodeStyle 一致且 memo', () => {
    expect(root.hasAttribute('style')).toBe(false);
    const views = root.querySelectorAll<LanhuElement>('view');
    expect(views.length).toBeGreaterThan(1);
    const target = views[1] as LanhuElement;
    const node = target.data;
    if (!node) throw new Error('WeakMap 数据挂载丢失');
    expect(target.css).toEqual(convertNodeStyle(node).style);
    expect(target.css).toBe(target.css);
    expect(target.hasAttribute('style')).toBe(false);
  });

  it('serialize：默认纯结构，inlineStyle 落盘懒样式', () => {
    const raw = serialize(root);
    expect(raw).not.toContain('style=');
    expect(raw).toContain('<view');

    const inline = serialize(buildVirtualDOM(sourceTree), { inlineStyle: true });
    expect(inline).toMatch(/^<view style="width:\d+px/);
    expect(inline).toContain(`lid="${sourceTree.id}"`);
    expect(inline).toContain('style=');
  });
});
