/**
 * Dev 预览渲染：虚拟树 → 占位容器 HTML 片段。
 *
 * 视觉完全由底图承担（`mocks/FigmaCover.png`，尺寸与画板一致，铺满画板容器）；
 * 元素只输出占位——绝对定位 + 尺寸，用于 hover 命中、选中标注、尺寸与距离计算。
 * 因此这里不输出任何视觉样式（背景/边框/阴影/字体）与文本内容。
 *
 * 内部模型的 left/top 实测为画板全局坐标；渲染时做坐标解算——沿父链做
 * `相对坐标 = 子全局 - 父全局`，元素以 `position:absolute` + `transform:translate`
 * 相对父级落位。画板容器为 relative 包含块并 overflow 裁切。
 */
import type { LanhuElement } from '../vdom';

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function renderNode(el: LanhuElement, level: number, originX: number, originY: number): string {
  const data = el.data;
  if (!data) return '';
  const tag = data.type === 'text' ? 'span' : 'div';
  const relX = (data.left ?? 0) - originX;
  const relY = (data.top ?? 0) - originY;
  const style = [
    'position:absolute',
    `transform:translate(${relX}px, ${relY}px)`,
    `width:${data.width ?? 0}px`,
    `height:${data.height ?? 0}px`,
  ].join(';');
  const lid = data.id !== undefined ? ` data-lid="${escapeHtml(data.id)}"` : '';
  const name = data.name !== undefined ? ` title="${escapeHtml(data.name)}"` : '';
  // 子树以自身全局坐标为新原点继续解算
  const inner = (Array.from(el.children) as LanhuElement[])
    .map((child) => renderNode(child, level + 1, data.left ?? 0, data.top ?? 0))
    .join('');
  return `<${tag}${lid}${name} data-level="${level}" style="${style}">${inner}</${tag}>`;
}

/** 虚拟树（画板根）→ 占位容器片段；画板即画布原点，忽略 position_x/position_y 源画布偏移 */
export function renderPreviewContainer(root: LanhuElement, coverUrl: string): string {
  const data = root.data;
  if (!data) throw new Error('根元素缺少层节点数据，请传入 buildVirtualDOM 产出的画板根元素');
  const children = (Array.from(root.children) as LanhuElement[])
    .map((child) => renderNode(child, 1, data.left ?? 0, data.top ?? 0))
    .join('');
  const style = [
    'position:relative',
    'overflow:hidden',
    `width:${data.width ?? 0}px`,
    `height:${data.height ?? 0}px`,
    `background-image:url(${coverUrl})`,
    'background-size:100% 100%',
    'background-repeat:no-repeat',
  ].join(';');
  return `<div data-dev-preview style="${style}">${children}</div>`;
}
