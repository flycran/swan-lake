import { describe, expect, it } from 'vitest';
import figmaJson from '../../../../mocks/figma_json.json';
import { convertDesignSource } from '../../design/convert';
import { buildLayerTree } from '../../design/tree';
import { buildVirtualDOM, type LanhuElement } from '../vdom';
import { renderPreviewContainer } from './render';

const root = buildVirtualDOM(
  buildLayerTree(convertDesignSource(figmaJson, 'd2c-figma')),
).artboardElement;

describe('预览占位渲染', () => {
  it('画板容器为 relative 包含块并铺底图', () => {
    const html = renderPreviewContainer(root, 'cover.png');
    expect(html).toMatch(
      /^<div data-dev-preview style="position:relative;overflow:hidden;width:\d+px/,
    );
    expect(html).toContain('background-image:url(cover.png)');
  });

  it('子层从 position 属性还原为预览渲染样式', () => {
    const html = renderPreviewContainer(root, 'cover.png');
    const child = root.children[0] as LanhuElement;
    const layout = child.layout;
    if (!layout || layout.position !== 'absolute') throw new Error('子层应为绝对定位布局');
    const left = child.getAttribute('position-x');
    const top = child.getAttribute('position-y');
    expect(left).toBe(String(Math.round(layout.left)));
    expect(top).toBe(String(Math.round(layout.top)));
    expect(html).toContain(`style="position:absolute;transform:translate(${left}px, ${top}px);`);
    expect(html).toContain('data-level="1"');
  });
});
