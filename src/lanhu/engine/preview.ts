/**
 * Dev 预览输出：虚拟树 → 可直接在浏览器打开的 HTML，给人快速目检布局用。
 *
 * 块层映射 `<div>`、text 层映射 `<span>`，HTML 结构保持层树的树状嵌套。
 * 内部模型的 left/top 实测为画板全局坐标，元素统一用 `position:fixed` 直出：
 * fixed 的包含块是视口而非 positioned 祖先，树状嵌套不会引入父级二次偏移，
 * 全局坐标无需解算即可正确落位。
 * shape 层（矢量形状）只输出空间占位：源数据的 paths 是 rect/ellipse 简化
 * 近似（真实矢量走切图底图，预览没有底图），绘制必然失真，故不画形状与色块。
 * 画板外内容暂不裁切（overflow 对 fixed 后代无效，裁切策略待坐标解算时一并
 * 处理）。旋转等变换不参与还原。
 */
import type { LanhuElement } from './vdom';

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** 懒样式字典 → CSS 声明序列 */
function styleEntries(el: LanhuElement): string[] {
  return Object.entries(el.css).map(([key, value]) => `${key}:${value}`);
}

/** shape 占位层只保留定位与尺寸，不带任何视觉样式 */
const SHAPE_PLACEHOLDER_KEEP = ['width', 'height'];

function renderNode(el: LanhuElement, level: number): string {
  const data = el.data;
  if (!data) return '';
  const isText = data.type === 'text';
  const isShape = data.type === 'shape';
  const tag = isText ? 'span' : 'div';
  const style = isShape
    ? Object.entries(el.css)
        .filter(([key]) => SHAPE_PLACEHOLDER_KEEP.includes(key))
        .map(([key, value]) => `${key}:${value}`)
    : styleEntries(el);
  const declarations = [
    'position:fixed',
    `left:${data.left ?? 0}px`,
    `top:${data.top ?? 0}px`,
    ...style,
  ];
  if (isText) declarations.push('white-space:pre-wrap');
  const lid = data.id !== undefined ? ` data-lid="${escapeHtml(data.id)}"` : '';
  const name = data.name !== undefined ? ` title="${escapeHtml(data.name)}"` : '';
  const inner = isText
    ? escapeHtml(el.textContent ?? '')
    : (Array.from(el.children) as LanhuElement[])
        .map((child) => renderNode(child, level + 1))
        .join('');
  return `<${tag}${lid}${name} data-level="${level}" style="${declarations.join(';')}">${inner}</${tag}>`;
}

export interface DevPreviewOptions {
  /** `<title>` 文案；默认取画板名 */
  title?: string;
}

/** 虚拟树（画板根）→ 完整 HTML 文档字符串 */
export function renderDevPreview(root: LanhuElement, options: DevPreviewOptions = {}): string {
  const data = root.data;
  if (!data) throw new Error('根元素缺少层节点数据，请传入 buildVirtualDOM 产出的画板根元素');
  const children = (Array.from(root.children) as LanhuElement[])
    .map((child) => renderNode(child, 1))
    .join('');
  // 画板容器同样 fixed 定位到画板原点，与子元素共享视口坐标系
  const declarations = [
    'position:fixed',
    `left:${data.left ?? 0}px`,
    `top:${data.top ?? 0}px`,
    ...styleEntries(root),
  ];
  const title = options.title ?? data.name ?? '画板预览';
  return [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${escapeHtml(title)}</title>`,
    '</head>',
    '<body style="margin:0;background:#202124">',
    `<div data-dev-preview style="${declarations.join(';')}">${children}</div>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
