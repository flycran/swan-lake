/**
 * 虚拟 DOM 层：层树 → linkedom 虚拟 HTML。
 *
 * 样式在构建时（布局解算后）直接算好并写入 style 属性，构建完成的树即带完整内联样式。
 * 扩展元素只能用构造函数实例化，不支持从html反向解析，该项目也不需要解析功能
 */
import { HTMLElement, HTMLStyleElement, parseHTML } from 'linkedom';
import { ToolResult } from '../../tool-result';
import type { SketchNodeInfo, SketchTextStyle } from '../design/model';
import type { SketchLayerNode } from '../design/tree';
import { issueReason } from '../issue';
import { convertNodeStyle, convertTextRunStyles, tokenFormatters } from './style';
import { collectTokenVariables } from './tokens';

/** 画板坐标系中的矩形；toJSON 兜底 vm 跨 realm 输出 */
export class DOMRect {
  x: number;
  y: number;
  width: number;
  height: number;

  constructor(x: number = 0, y: number = 0, width: number = 0, height: number = 0) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
  }

  get left(): number {
    return Math.min(this.x, this.x + this.width);
  }

  get top(): number {
    return Math.min(this.y, this.y + this.height);
  }

  get right(): number {
    return Math.max(this.x, this.x + this.width);
  }

  get bottom(): number {
    return Math.max(this.y, this.y + this.height);
  }

  toJSON() {
    return {
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
      top: this.top,
      right: this.right,
      bottom: this.bottom,
      left: this.left,
    };
  }
}

/** 图层的稳定描述（坐标使用画板坐标系，与 getBoundingClientRect 一致） */
export interface LayerRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 查询结果的统一描述；console / JSON.stringify 会直接输出该结构 */
export interface LayerRef {
  lid?: string;
  name?: string;
  type?: string;
  rect: LayerRect;
  /** 原始 slice 属性：'png' | 'svg' | 'png svg'；非切图层没有该字段 */
  slice?: string;
}

export interface LayerFindOptions {
  /** false（默认）为子串匹配，true 为完全相等 */
  exact?: boolean;
}

/** 虚拟 DOM 布局：相对最近父级原点的定位结果；子层另用 position-x/position-y 属性暴露 */
export type NodeLayout =
  | { position: 'relative' }
  | { position: 'absolute'; left: number; top: number };

export class LanhuElementView extends HTMLElement {
  constructor(
    readonly info: SketchNodeInfo,
    readonly layout: NodeLayout,
    ownerDocument?: any,
  ) {
    super(ownerDocument, 'view');
  }

  getAttribute(name: string): string | null {
    // linkedom 不做属性名小写化；DOM 标准要求 HTML 文档中的元素按 ASCII 小写匹配
    return super.getAttribute(name.toLowerCase());
  }

  getBoundingClientRect(): DOMRect {
    return new DOMRect(
      this.info.left ?? 0,
      this.info.top ?? 0,
      this.info.width ?? 0,
      this.info.height ?? 0,
    );
  }

  get lid(): string | undefined {
    return this.getAttribute('lid') ?? undefined;
  }

  get name(): string | undefined {
    return this.getAttribute('name') ?? this.info.name;
  }

  get type(): string | undefined {
    return this.info.type;
  }

  get slice(): string | undefined {
    return this.getAttribute('slice') ?? undefined;
  }

  get rect(): LayerRect {
    const { x, y, width, height } = this.getBoundingClientRect();
    return { x, y, width, height };
  }

  /** 在当前元素的后代中按文本查找；与 element.querySelectorAll 一样不包含自身 */
  findByText(text: string, options: LayerFindOptions = {}): LanhuElementView[] {
    return findTextMatches(this, text, options, false);
  }

  /**
   * linkedom 的 HTMLElement 默认把自身序列化成内部数组；
   * 这里统一成查询结果结构，便于 console.log / JSON.stringify 读取。
   * 基类签名是 any[]，返回 LayerRef 时用 any 兼容第三方类型。
   */
  toJSON(): any {
    return {
      lid: this.lid,
      name: this.name,
      type: this.type,
      rect: this.rect,
      slice: this.slice,
    };
  }
}

export class LanhuElementText extends HTMLElement {
  constructor(ownerDocument?: any) {
    super(ownerDocument, 'text');
  }
}

interface DesignHit {
  element: LanhuElementView;
  rect: DOMRect;
}

function containsPoint(rect: DOMRect, x: number, y: number): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

function collectHitBoxes(element: LanhuElementView, x: number, y: number, hits: DesignHit[]): void {
  const rect = element.getBoundingClientRect();
  const children = Array.from(element.children) as (LanhuElementView | LanhuElementText)[];
  // 逆序遍历并先递归子节点，得到从最上层到最下层的绘制顺序
  for (let index = children.length - 1; index >= 0; index -= 1) {
    const child = children[index]!;
    // text 只是文本内容，没有几何信息，不参与命中
    if (child instanceof LanhuElementView) collectHitBoxes(child, x, y, hits);
  }
  if (containsPoint(rect, x, y)) hits.push({ element, rect });
}

/** 一次遍历收集完整命中栈；坐标是画板坐标系 */
function collectHitStack(root: LanhuElementView, x: number, y: number): DesignHit[] {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
  const hits: DesignHit[] = [];
  collectHitBoxes(root, x, y, hits);
  return hits;
}

/** 旧接口：返回命中顺序中的第 level 个图层 */
function createElementFromPoint(
  root: LanhuElementView,
): (x: number, y: number, level?: number) => LanhuElementView | null {
  return (x, y, level = 1) => {
    const index = Math.trunc(level);
    if (!Number.isFinite(level) || index < 1) return null;
    return collectHitStack(root, x, y)[index - 1]?.element ?? null;
  };
}

/** 复数版：返回完整命中栈，从最上层到最下层 */
function createElementsFromPoint(
  root: LanhuElementView,
): (x: number, y: number) => LanhuElementView[] {
  return (x, y) => collectHitStack(root, x, y).map(({ element }) => element);
}

function collectLayerViews(root: LanhuElementView, includeRoot: boolean): LanhuElementView[] {
  const views = [...root.querySelectorAll('view')] as LanhuElementView[];
  return includeRoot ? [root, ...views] : [...views];
}

function matchLayerValue(value: string | undefined, query: string, exact: boolean): boolean {
  if (value === undefined) return false;
  return exact ? value === query : value.includes(query);
}

/** 只匹配文本图层的 textContent；includeRoot 用于 document 级查询覆盖画板根 */
function findTextMatches(
  root: LanhuElementView,
  text: string,
  options: LayerFindOptions,
  includeRoot: boolean,
): LanhuElementView[] {
  if (typeof text !== 'string' || text.length === 0) return [];
  const exact = options.exact === true;
  return collectLayerViews(root, includeRoot).filter(
    (element) =>
      element.info.type === 'text' && matchLayerValue(element.textContent ?? '', text, exact),
  );
}

/** 兼容旧调用方的类型名；所有图层节点现在都是 view */
export type LanhuElement = LanhuElementView;

/** 画板文档：除标准 Document 外，挂载画板与 token 样式表入口 */
export type LanhuDocument = Omit<Document, 'elementFromPoint' | 'elementsFromPoint'> & {
  /** 画板根元素；构建画板文档时挂载 */
  artboardElement: LanhuElementView;
  /** token 样式表节点；cssVars 且存在 token 时挂载在 document 上 */
  styleElement?: HTMLStyleElement;
  elementFromPoint(x: number, y: number, level?: number): LanhuElementView | null;
  elementsFromPoint(x: number, y: number): LanhuElementView[];
  findByText(text: string, options?: LayerFindOptions): LanhuElementView[];
};

interface Engine {
  document: Document;
  cssVars: boolean;
  includeName: boolean;
  includeStyle: boolean;
}

/** 每个画板独立创建文档，避免跨画板共享 registry 或状态 */
function createEngine(cssVars: boolean, includeName: boolean, includeStyle: boolean): Engine {
  const { document } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  const engineDocument = document;

  return {
    document: engineDocument,
    cssVars,
    includeName,
    includeStyle,
  };
}

/**
 * 样式字典 → style 属性文本。
 *
 * 写入走属性字符串而不是 CSSOM：值里可能含分号（如 data URI），CSSOM 会截断。
 */
function styleText(style: Record<string, string | number>): string {
  return Object.entries(style)
    .map(([key, value]) => `${key}: ${value};`)
    .join(' ');
}

/** 把样式字典写入元素的 style 属性；空字典不写属性 */
function applyStyle(el: HTMLElement, style: Record<string, string | number>): void {
  const text = styleText(style);
  if (text) el.setAttribute('style', text);
}

/** 剥离子树结构，只保留节点自身数据 */
function nodeInfo(node: SketchLayerNode): SketchNodeInfo {
  const { children, level, ...info } = node;
  return info;
}

interface TextRunSegment {
  content: string;
  style: Record<string, string | number>;
}

/**
 * 逐段内容：优先 run 自带 content，其拼接结果须与整段文本一致；
 * 不一致时按 location/length 切分；仍无法还原整段文本则放弃拆段，避免丢字或重复。
 */
function splitContents(full: string | undefined, runs: SketchTextStyle[]): string[] | null {
  const byContent = runs.map((run) => run.content);
  if (byContent.every((content): content is string => content !== undefined)) {
    if (full === undefined || byContent.join('') === full) return byContent;
  }
  if (full === undefined) return null;
  const byRange: string[] = [];
  for (const run of runs) {
    if (run.location === undefined || run.length === undefined) return null;
    byRange.push(full.slice(run.location, run.location + run.length));
  }
  return byRange.join('') === full ? byRange : null;
}

/** 富文本分段失败提示：源数据异常时退回整段，并引导反馈 */
function richTextFallbackReason(node: SketchLayerNode): string {
  const label = node.id ?? node.name ?? '(无 id)';
  return issueReason(`富文本分段无法还原整段文本，已退回整段输出（图层 ${label}）`);
}

/**
 * 多段文本 → 每段的内容与文本样式。
 * 内容无法还原整段文本时记录警告并返回 null，保留整段落在一个 text 元素的旧行为。
 */
function splitTextRuns(node: SketchLayerNode, engine: Engine): TextRunSegment[] | null {
  const font = node.font;
  const runs = font?.styles ?? [];
  if (!font || runs.length <= 1) return null;
  const contents = splitContents(font.content, runs);
  if (!contents) {
    ToolResult.notice(richTextFallbackReason(node));
    return null;
  }
  const styles = convertTextRunStyles(font, { cssVars: engine.cssVars });
  return contents.map((content, index) => ({ content, style: styles[index] ?? {} }));
}

/** 图层偏移只作为查询数据输出，预览再还原为渲染样式；统一四舍五入为整数 */
function setLayerPosition(el: LanhuElementView, layout: NodeLayout): void {
  if (layout.position !== 'absolute') return;
  el.setAttribute('position-x', String(Math.round(layout.left)));
  el.setAttribute('position-y', String(Math.round(layout.top)));
}

/** 文本内容元素：只带可选文本样式，不带布局声明；图层级样式与布局由外层 view 承载 */
function buildTextElement(
  engine: Engine,
  content: string,
  style: Record<string, string | number> = {},
): HTMLElement {
  const el = new LanhuElementText(engine.document);
  if (engine.includeStyle) applyStyle(el, style);
  el.textContent = content;
  return el;
}

/** 父级全局原点；null 表示画板根（作为 relative 包含块） */
function buildElement(
  engine: Engine,
  node: SketchLayerNode,
  origin: { left: number; top: number } | null,
): LanhuElementView {
  const { document } = engine;
  // 全局坐标 → 相对父级的偏移；根画板不参与偏移
  const layout: NodeLayout =
    origin === null
      ? { position: 'relative' }
      : {
          position: 'absolute',
          left: (node.left ?? 0) - origin.left,
          top: (node.top ?? 0) - origin.top,
        };
  // 所有层节点统一用 view；<text> 只表达文本内容
  const el = new LanhuElementView(nodeInfo(node), layout, document);
  if (node.id !== undefined) el.setAttribute('lid', node.id);
  setLayerPosition(el, layout);
  // 图层名作为普通 name 属性暴露；属性值转义交给 linkedom 的序列化
  if (engine.includeName && node.name !== undefined) el.setAttribute('name', node.name);
  /** slice 标记可用导出格式，切图下载按 lids 与 format 取图 */
  const formats: string[] = [];
  if (node.image?.imageUrl) formats.push('png');
  if (node.image?.svgUrl) formats.push('svg');
  if (formats.length > 0) el.setAttribute('slice', formats.join(' '));

  // 精简模式只保留层级、id 和定位，不计算无用的视觉样式
  if (engine.includeStyle) {
    applyStyle(el, convertNodeStyle(node, { cssVars: engine.cssVars }).style);
    // 富文本按 run 拆成独立 text 节点：每段只带文本样式；父元素保留首段样式与布局
    if (node.type === 'text') {
      const segments = splitTextRuns(node, engine);
      if (segments) {
        for (const segment of segments) {
          el.appendChild(buildTextElement(engine, segment.content, segment.style));
        }
      } else {
        el.appendChild(buildTextElement(engine, node.font?.content ?? ''));
      }
    }
  } else if (node.type === 'text') {
    el.appendChild(buildTextElement(engine, node.font?.content ?? ''));
  }
  const self = { left: node.left ?? 0, top: node.top ?? 0 };
  for (const child of node.children) el.appendChild(buildElement(engine, child, self));
  return el;
}

export interface BuildOptions {
  /**
   * token 绑定值输出为 `var(--token)`，并把整图 token 声明作为 `<style>` 元素
   * 挂到文档 body 首位（与画板根元素并列），同时暴露为 `document.styleElement`。
   */
  cssVars?: boolean;
  /** 是否输出 name 属性；关闭后只保留元素自身数据中的图层名 */
  includeName?: boolean;
  /** 是否输出元素 style 与 token 样式声明；关闭后适合粗略查看层级结构 */
  includeStyle?: boolean;
}

/** CSS 变量声明 → `:root` 规则文本；空表返回空串 */
function cssVariablesText(variables: Record<string, string>): string {
  const entries = Object.entries(variables);
  if (entries.length === 0) return '';
  const declarations = entries.map(([name, value]) => `  ${name}: ${value};`).join('\n');
  return `\n:root {\n${declarations}\n}`;
}

/** token 声明 → 文档 body 首位的 style 元素，并挂载为 document.styleElement */
function attachTokenStyle(doc: Document, variables: Record<string, string>): void {
  const text = cssVariablesText(variables);
  if (!text) return;
  const style = doc.createElement('style');
  style.textContent = text;
  doc.body.insertBefore(style, doc.body.firstChild);
  Object.defineProperty(doc, 'styleElement', {
    get: () => style,
    configurable: true,
  });
}

/** 层树 → 画板虚拟文档；根元素与画板级查询 API 都挂载在 document 上 */
export function buildVirtualDOM(root: SketchLayerNode, options: BuildOptions = {}): LanhuDocument {
  const cssVars = options.cssVars === true;
  const includeName = options.includeName !== false;
  const includeStyle = options.includeStyle !== false;
  const engine = createEngine(cssVars, includeName, includeStyle);
  const el = buildElement(engine, root, null);
  const lanhuDocument: LanhuDocument = Object.assign(engine.document, {
    artboardElement: el,
    elementFromPoint: createElementFromPoint(el),
    elementsFromPoint: createElementsFromPoint(el),
    findByText: (text: string, options: LayerFindOptions = {}) =>
      findTextMatches(el, text, options, true),
  });
  if (cssVars && includeStyle) {
    attachTokenStyle(engine.document, collectTokenVariables(root, tokenFormatters()));
  }
  // @ts-expect-error 第三方类型缺陷
  lanhuDocument.body.appendChild(el);
  return lanhuDocument;
}
