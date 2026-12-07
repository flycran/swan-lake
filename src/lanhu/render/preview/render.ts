/**
 * Dev 预览渲染：虚拟树 → 占位容器 HTML 片段。
 *
 * 视觉完全由底图承担（`mocks/FigmaCover.png`，尺寸与画板一致，铺满画板容器）；
 * 元素只输出占位——绝对定位 + 尺寸，用于 hover 命中、选中标注、尺寸与距离计算。
 * 因此这里不输出任何视觉样式（背景/边框/阴影/字体）与文本内容。
 *
 * 定位直接取虚拟 DOM 层解算好的 `layout`（相对父级原点），本层不做坐标运算；
 * 元素以 `position:absolute` + `transform:translate` 相对父级落位。画板容器为
 * relative 包含块并 overflow 裁切。
 */
import type { LanhuElement } from '../vdom';

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function renderNode(el: LanhuElement, level: number): string {
  const info = el.info;
  if (!info) return '';
  const tag = info.type === 'text' ? 'span' : 'div';
  const layout = el.layout;
  if (!layout) return '';
  const style = [`position:${layout.position}`];
  if (layout.position === 'absolute') {
    style.push(`transform:translate(${layout.left}px, ${layout.top}px)`);
  }
  style.push(`width:${info.width ?? 0}px`, `height:${info.height ?? 0}px`);
  const lid = info.id !== undefined ? ` data-lid="${escapeHtml(info.id)}"` : '';
  const name = info.name !== undefined ? ` title="${escapeHtml(info.name)}"` : '';
  const inner = (Array.from(el.children) as LanhuElement[])
    .map((child) => renderNode(child, level + 1))
    .join('');
  return `<${tag}${lid}${name} data-level="${level}" style="${style.join(';')}">${inner}</${tag}>`;
}

/** 虚拟树（画板根）→ 占位容器片段；画板即画布原点，忽略 position_x/position_y 源画布偏移 */
export function renderPreviewContainer(root: LanhuElement, coverUrl: string): string {
  const info = root.info;
  if (!info) throw new Error('根元素缺少层节点数据，请传入 buildVirtualDOM 产出的画板根元素');
  const children = (Array.from(root.children) as LanhuElement[])
    .map((child) => renderNode(child, 1))
    .join('');
  const style = [
    'position:relative',
    'overflow:hidden',
    `width:${info.width ?? 0}px`,
    `height:${info.height ?? 0}px`,
    `background-image:url(${coverUrl})`,
    'background-size:100% 100%',
    'background-repeat:no-repeat',
  ].join(';');
  return `<div data-dev-preview style="${style}">${children}</div>`;
}
