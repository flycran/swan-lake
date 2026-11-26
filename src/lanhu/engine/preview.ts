/**
 * Dev 预览输出：虚拟树 → 可直接在浏览器打开的 HTML，给人快速目检布局用。
 *
 * 块层映射 `<div>`、text 层映射 `<span>`。内部模型的 left/top 是相对父层的
 * （figma 源语义），每层元素 absolute 定位后，子元素的包含块即父元素，
 * 嵌套结构天然完成逐层累加，视觉位置全局正确。画布容器按画板尺寸创建并
 * overflow 裁切，与 figma 画板边界行为一致（画板外的溢出内容同样不可见）。
 * 旋转等变换不参与还原。
 */
import type { LanhuElement } from './vdom';

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** 懒样式字典 → CSS 声明序列 */
function styleEntries(el: LanhuElement): string[] {
  return Object.entries(el.css).map(([key, value]) => `${key}:${value}`);
}

function renderNode(el: LanhuElement): string {
  const data = el.data;
  if (!data) return '';
  const isText = data.type === 'text';
  const tag = isText ? 'span' : 'div';
  const declarations = [
    'position:absolute',
    `left:${data.left ?? 0}px`,
    `top:${data.top ?? 0}px`,
    ...styleEntries(el),
  ];
  if (isText) declarations.push('white-space:pre-wrap');
  const lid = data.id !== undefined ? ` data-lid="${escapeHtml(data.id)}"` : '';
  const inner = isText
    ? escapeHtml(el.textContent ?? '')
    : Array.from(el.children)
        .map((child) => renderNode(child as LanhuElement))
        .join('');
  return `<${tag}${lid} style="${declarations.join(';')}">${inner}</${tag}>`;
}

export interface DevPreviewOptions {
  /** `<title>` 文案；默认取画板名 */
  title?: string;
}

/** 虚拟树（画板根）→ 完整 HTML 文档字符串 */
export function renderDevPreview(root: LanhuElement, options: DevPreviewOptions = {}): string {
  const data = root.data;
  if (!data) throw new Error('根元素缺少层节点数据，请传入 buildVirtualDOM 产出的画板根元素');
  const children = Array.from(root.children)
    .map((child) => renderNode(child as LanhuElement))
    .join('');
  const declarations = [
    'position:relative',
    'margin:0 auto',
    'overflow:hidden',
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
    '<body style="margin:0;padding:24px;background:#202124">',
    `<div data-dev-preview style="${declarations.join(';')}">${children}</div>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
