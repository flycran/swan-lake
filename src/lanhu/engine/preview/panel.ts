/**
 * 悬浮样式面板：显示选中节点经 convertNodeStyle 计算出的 CSS 属性。
 *
 * 面板只读，不参与画布渲染——预览视觉由底图承担，这里的样式用于核对
 * 转换器输出的属性值与官方语义。
 */
import type { SketchLayerNode } from '../../design-tree';
import { convertNodeStyle } from '../../sketch-style';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** CSS 声明形态：`key: value;`，可直接复制进样式表 */
const row = (key: string, value: string): string =>
  `<div class="style-row"><span class="style-key">${escapeHtml(key)}</span>: <span class="style-val">${escapeHtml(value)}</span>;</div>`;

const section = (title: string): string => `<div class="panel-section">${escapeHtml(title)}</div>`;

/** 挂载面板，返回更新函数：传入 null 显示空态 */
export function mountPanel(container: HTMLElement): (node: SketchLayerNode | null) => void {
  const render = (node: SketchLayerNode | null): void => {
    if (!node) {
      container.innerHTML = '<div class="panel-empty">点击画布中的元素查看样式</div>';
      return;
    }
    const { style, unrepresented, textRuns } = convertNodeStyle(node);
    const parts: string[] = [
      `<div class="panel-head"><div class="panel-name">${escapeHtml(node.name ?? '(未命名)')}</div>`,
      `<div class="panel-meta">${escapeHtml(node.type ?? 'unknown')}${node.id ? ` · ${escapeHtml(node.id)}` : ''}</div></div>`,
      `<div class="panel-size">${node.width ?? 0} × ${node.height ?? 0}</div>`,
      section('style'),
      ...Object.entries(style).map(([key, value]) => row(key, String(value))),
    ];
    for (const [index, run] of textRuns.entries()) {
      parts.push(section(`textRuns[${index}]`));
      parts.push(...Object.entries(run).map(([key, value]) => row(key, String(value))));
    }
    for (const note of unrepresented) {
      parts.push(`<div class="panel-note">${escapeHtml(note)}</div>`);
    }
    container.innerHTML = parts.join('');
  };
  render(null);
  return render;
}
