/**
 * 虚拟 DOM → 可读 HTML。
 *
 * 逐节点序列化，块级元素之间按 2 空格缩进换行。为避免格式化改变文本内容：
 * `text` 元素、包含 `text` 子元素的容器、保留空白的原始文本元素
 * （style/script/pre/textarea）以及含直接文本的元素整体内联输出，
 * 不在内部插入空白文本节点；属性与文本沿用元素自身的序列化结果，不做改写。
 *
 * 输出的空白文本节点只出现在块级元素之间（画板内子层均为绝对定位），不影响
 * 布局与文本内容。
 */

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const COMMENT_NODE = 8;

const INDENT = '  ';

/** 内容属于原始文本、不能插入空白的标签 */
const RAW_TEXT_TAGS = new Set(['style', 'script', 'pre', 'textarea']);

function indent(depth: number): string {
  return INDENT.repeat(depth);
}

function escapeText(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** 元素是否含非空白直接文本；含文本的元素必须整体内联，否则会改变文本内容 */
function hasDirectText(el: Element): boolean {
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === TEXT_NODE && (node.textContent ?? '').trim() !== '') return true;
  }
  return false;
}

/** 富文本段之间的空白会影响内联文本排版，因此 text 子元素容器也整体内联 */
function hasTextElementChild(el: Element): boolean {
  return Array.from(el.childNodes).some((node) => {
    if (node.nodeType !== ELEMENT_NODE) return false;
    return (node as Element).localName === 'text';
  });
}

/** 是否必须保持内部原样输出 */
function isInline(el: Element): boolean {
  return (
    RAW_TEXT_TAGS.has(el.localName) ||
    el.localName === 'text' ||
    hasDirectText(el) ||
    hasTextElementChild(el)
  );
}

function hasElementChild(el: Element): boolean {
  return Array.from(el.childNodes).some((node) => node.nodeType === ELEMENT_NODE);
}

/** 取开放标签：浅克隆序列化后去掉自动补上的闭合标签 */
function openTag(el: Element): string {
  const html = (el.cloneNode(false) as Element).outerHTML;
  const close = `</${el.localName}>`;
  return html.endsWith(close) ? html.slice(0, html.length - close.length) : html;
}

function serializeNode(node: Node, depth: number): string {
  if (node.nodeType === ELEMENT_NODE) return serializeElement(node as Element, depth);
  if (node.nodeType === TEXT_NODE) {
    const text = (node.textContent ?? '').trim();
    return text ? `${indent(depth)}${escapeText(text)}` : '';
  }
  if (node.nodeType === COMMENT_NODE) {
    return `${indent(depth)}<!--${node.textContent ?? ''}-->`;
  }
  return '';
}

function serializeElement(el: Element, depth: number): string {
  if (isInline(el) || !hasElementChild(el)) return `${indent(depth)}${el.outerHTML}`;
  const children = Array.from(el.childNodes)
    .map((child) => serializeNode(child, depth + 1))
    .filter(Boolean)
    .join('\n');
  return `${indent(depth)}${openTag(el)}\n${children}\n${indent(depth)}</${el.localName}>`;
}

/** 元素的子节点 → 缩进换行的 HTML 片段（等价 innerHTML，但带格式） */
export function formatHtml(parent: ParentNode): string {
  return Array.from(parent.childNodes)
    .map((node) => serializeNode(node, 0))
    .filter(Boolean)
    .join('\n');
}
