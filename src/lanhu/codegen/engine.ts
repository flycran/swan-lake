/**
 * 设计图 code 元数据 → 两层代码中间表示 → 目标代码。
 *
 * 第一层是结构树，只描述标签、属性和样式类引用；
 * 第二层是样式规则，与结构解耦。渲染层可以把规则输出成 CSS，也可以内联回结构。
 */
import type { Options as TwirlOptions } from 'twirlwind';
import { twirl } from 'twirlwind';
import type { CodeMetadataNode } from './model';

export type CodeStyleFormat = 'css' | 'inline' | 'tailwind';

/** 结构层节点；css/inline 使用 className，tailwind 渲染时由样式层生成工具类 */
export interface CodeStructureNode {
  tag: 'div' | 'span' | 'img';
  /** 稳定节点标识，来自 layerId 或 id */
  key: string;
  className?: string;
  attributes: Record<string, string>;
  /** 蓝湖文本已经带 HTML 实体和换行标签，这里按 HTML 片段原样输出 */
  html?: string;
  children: CodeStructureNode[];
}

/** 样式层规则；selector 当前是结构层的 class */
export interface CodeStyleRule {
  selector: string;
  declarations: Record<string, string>;
}

export interface GenerateCodeOptions {
  /**
   * css：结构和样式分开输出；
   * inline：渲染时把样式层写回节点的 style 属性。
   * tailwind：把样式声明转换成精确的 Tailwind 工具类。
   */
  format?: CodeStyleFormat;
  /** 生成的样式类前缀 */
  classPrefix?: string;
}

export interface DesignCodeResult {
  format: CodeStyleFormat;
  /** 结构层；inline 渲染不会改变该层 */
  structure: CodeStructureNode;
  /** 样式层；inline 模式也保留，方便后续切换或二次处理 */
  styles: CodeStyleRule[];
  html: string;
  /** 仅 css 格式返回 */
  css?: string;
}

interface BuildContext {
  classPrefix: string;
  usedClassNames: Set<string>;
}

const RESERVED_HTML_ATTRIBUTES = new Set([
  'children',
  'className',
  'key',
  'lines',
  'src',
  'style',
  'text',
]);

/** Lanhu codegen 数值样式省略单位时的无单位 CSS 属性 */
const UNITLESS_CSS_PROPERTIES = new Set([
  'column-count',
  'flex-grow',
  'flex-shrink',
  'font-weight',
  'opacity',
  'order',
  'z-index',
]);

const TAILWIND_OPTIONS = {
  allowArbitraryValues: true,
  allowArbitraryProperties: true,
  compression: 'safe',
  sort: 'grouped',
  // 调色板名称会随 Tailwind 版本或主题配置变化，保留精确颜色值比匹配 token 更可靠。
  colorMatch: 'none',
  numericMultipliers: 'integer',
} satisfies TwirlOptions;

function slugifyClassName(value: string): string {
  const slug = value.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || 'node';
}

function uniqueClassName(node: CodeMetadataNode, context: BuildContext): string {
  const source = node.layerId || node.id || node.eleName;
  const base = `${context.classPrefix}-${slugifyClassName(source)}`;
  let className = base;
  let serial = 2;
  while (context.usedClassNames.has(className)) {
    className = `${base}-${serial}`;
    serial += 1;
  }
  context.usedClassNames.add(className);
  return className;
}

function cssPropertyName(key: string): string {
  if (/^[a-z][a-z0-9-]*$/.test(key)) return key;
  return key.replace(/[A-Z]+/g, (part) => `-${part.toLowerCase()}`);
}

/** Lanhu 的私有枚举转标准 CSS 值 */
function cssPropertyValue(key: string, value: string): string {
  if (key === 'justify-content') {
    if (value === 'flex-center') return 'center';
    if (value === 'flex-left') return 'flex-start';
    if (value === 'flex-right') return 'flex-end';
  }
  return value;
}

function cssFontFamily(value: string): string {
  const generic =
    /^(inherit|initial|revert|unset|serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif|ui-monospace)$/i;
  if (generic.test(value) || /^(['"]).*\1$/.test(value)) return value;
  return `'${value.replaceAll("'", "\\'")}', sans-serif`;
}

function normalizeDeclarationValue(key: string, value: string | number): string {
  const property = cssPropertyName(key);
  if (typeof value === 'number') {
    // Lanhu 元数据里的 lineHeight 数值按百分比语义输出；其他数值长度补 px。
    if (property === 'line-height') return `${Number(value.toFixed(2))}%`;
    if (UNITLESS_CSS_PROPERTIES.has(property)) return String(value);
    return `${value}px`;
  }
  return value.trim();
}

function normalizeDeclarations(node: CodeMetadataNode): Record<string, string> {
  // props.style 是面向生成 DOM 的样式；外层 style 混有图层定位信息，不适合直接写入 CSS。
  const declarations: Record<string, string> = {};

  for (const [key, value] of Object.entries(node.props.style ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    const property = cssPropertyName(key);
    const normalizedValue =
      typeof value === 'number'
        ? normalizeDeclarationValue(key, value)
        : cssPropertyValue(property, value.trim());
    if (!normalizedValue) continue;
    if (property === 'font-family') {
      declarations[property] = cssFontFamily(normalizedValue);
      continue;
    }
    declarations[property] = normalizedValue;
  }

  return declarations;
}

function textElement(node: CodeMetadataNode, className: string): CodeStructureNode {
  return {
    tag: 'span',
    key: node.layerId || node.id,
    className,
    attributes: {},
    html: node.props.text ?? node.data.value,
    children: [],
  };
}

function imageElement(node: CodeMetadataNode, className: string): CodeStructureNode {
  const src = node.props.src ?? node.data.value;
  return {
    tag: 'img',
    key: node.layerId || node.id,
    className,
    attributes: {
      alt: '',
      ...(typeof src === 'string' && src ? { src } : {}),
    },
    children: [],
  };
}

function structureElement(
  node: CodeMetadataNode,
  context: BuildContext,
  styles: CodeStyleRule[],
): CodeStructureNode {
  const className = uniqueClassName(node, context);
  const key = node.layerId || node.id || node.eleName;
  const common = { key, className };
  const element =
    node.type === 'lanhutext'
      ? textElement(node, className)
      : node.type === 'lanhuimage'
        ? imageElement(node, className)
        : { tag: 'div' as const, ...common, attributes: {}, children: [] };

  // 结构层只追加非视觉属性；样式统一进入 style rules。
  for (const [key, value] of Object.entries(node.props ?? {})) {
    if (RESERVED_HTML_ATTRIBUTES.has(key) || typeof value !== 'string') continue;
    if (key === 'src' && element.tag === 'img') continue;
    element.attributes[key] = value;
  }

  const declarations = normalizeDeclarations(node);
  if (Object.keys(declarations).length > 0) {
    styles.push({ selector: `.${className}`, declarations });
  }

  element.children = node.children.map((child) => structureElement(child, context, styles));
  return element;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inlineStyle(declarations: Record<string, string>): string {
  return Object.entries(declarations)
    .map(([key, value]) => `${key}: ${value}`)
    .join('; ');
}

function tailwindClassName(declarations: Record<string, string> | undefined): string {
  if (!declarations || Object.keys(declarations).length === 0) return '';

  const result = twirl.convert(declarations, TAILWIND_OPTIONS);
  if (result.unmatched.length > 0) {
    const declarationsText = result.unmatched
      .map(({ property, value }) => `${property}: ${value}`)
      .join('; ');
    throw new Error(`Tailwind 无法无损转换样式：${declarationsText}`);
  }
  return result.className;
}

function renderAttributes(
  element: CodeStructureNode,
  declarationsBySelector: Map<string, Record<string, string>>,
  format: CodeStyleFormat,
): string {
  const attributes: Array<[string, string]> = [];
  if (format === 'tailwind') {
    const declarations = element.className
      ? declarationsBySelector.get(`.${element.className}`)
      : undefined;
    const className = tailwindClassName(declarations);
    if (className) attributes.push(['class', className]);
  } else if (format === 'css' && element.className) {
    attributes.push(['class', element.className]);
  }

  for (const [key, value] of Object.entries(element.attributes)) {
    attributes.push([key, value]);
  }

  if (format === 'inline') {
    const declarations = element.className
      ? declarationsBySelector.get(`.${element.className}`)
      : undefined;
    const style = declarations ? inlineStyle(declarations) : '';
    if (style) attributes.push(['style', style]);
  }

  return attributes.map(([key, value]) => ` ${key}="${escapeHtml(value)}"`).join('');
}

function renderStructure(
  element: CodeStructureNode,
  declarationsBySelector: Map<string, Record<string, string>>,
  format: CodeStyleFormat,
  depth = 0,
): string {
  const indent = '  '.repeat(depth);
  const attributes = renderAttributes(element, declarationsBySelector, format);

  if (element.tag === 'img') return `${indent}<img${attributes} />`;

  const openTag = `<${element.tag}${attributes}>`;
  if (element.html !== undefined) return `${indent}${openTag}${element.html}</${element.tag}>`;

  if (element.children.length === 0) return `${indent}${openTag}</${element.tag}>`;

  const children = element.children
    .map((child) => renderStructure(child, declarationsBySelector, format, depth + 1))
    .join('\n');
  return `${indent}${openTag}\n${children}\n${indent}</${element.tag}>`;
}

function renderCss(styles: CodeStyleRule[]): string {
  return styles
    .map((rule) => {
      const declarations = Object.entries(rule.declarations)
        .map(([key, value]) => `  ${key}: ${value};`)
        .join('\n');
      return `${rule.selector} {\n${declarations}\n}`;
    })
    .join('\n\n');
}

/**
 * 把蓝湖 code metadata 编译为结构 + 样式两层代码。
 */
export function generateDesignCode(
  metadata: CodeMetadataNode,
  options: GenerateCodeOptions = {},
): DesignCodeResult {
  const format = options.format ?? 'css';
  const classPrefix = slugifyClassName(options.classPrefix ?? 'lanhu');
  const styles: CodeStyleRule[] = [];
  const structure = structureElement(metadata, { classPrefix, usedClassNames: new Set() }, styles);
  const html = renderStructure(
    structure,
    new Map(styles.map((rule) => [rule.selector, rule.declarations])),
    format,
  );

  return format === 'css'
    ? { format, structure, styles, html, css: renderCss(styles) }
    : { format, structure, styles, html };
}
