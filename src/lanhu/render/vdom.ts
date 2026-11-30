/**
 * 虚拟 DOM 层：层树 → linkedom 虚拟 HTML。
 *
 * 样式在构建时（布局解算后）直接算好并写入 style 属性，不做访问时懒计算；
 * 因此构建完成的树已带完整内联样式，序列化无需再遍历触发。
 *
 * linkedom 的 customElements registry 是 per-document 的，且同一个类不能注册到第二个
 * registry，因此每个画板构建时创建独立 document 并现场定义元素类。
 */
import { parseHTML } from 'linkedom';
import type { SketchNodeInfo, SketchTextStyle } from '../design/model';
import type { SketchLayerNode } from '../design/tree';
import { issueReason } from '../issue';
import { convertNodeStyle, convertTextRunStyles, type NodeLayout, tokenFormatters } from './style';
import { collectTokenVariables } from './tokens';

/** 引擎元素：linkedom 元素 + 节点自身数据与布局；style 属性在构建时已算好 */
export type LanhuElement = HTMLElement & {
  /** 节点自身数据（不含子树），供运行时与渲染读取 */
  readonly info: SketchNodeInfo | null;
  readonly layout: NodeLayout;
};

/** 画板文档：除标准 Document 外，挂载画板与 token 样式表入口 */
export type LanhuDocument = Document & {
  /** 画板根元素；由 runScript 在沙箱中注入 */
  artboardElement?: LanhuElement;
  /** token 样式表节点；cssVars 且存在 token 时挂载在 document 上 */
  styleElement?: HTMLStyleElement;
};

interface Engine {
  document: LanhuDocument;
  infoMap: WeakMap<Element, SketchNodeInfo>;
  layoutMap: WeakMap<Element, NodeLayout>;
  cssVars: boolean;
  /** 数据异常但不影响构建的警告 */
  warn: (message: string) => void;
}

/** 每个画板独立创建文档与元素类，避免跨画板共享 customElements registry */
function createEngine(cssVars: boolean, warn: (message: string) => void): Engine {
  const { document, customElements, HTMLElement } = parseHTML(
    '<!DOCTYPE html><html><head></head><body></body></html>',
  );
  const infoMap = new WeakMap<Element, SketchNodeInfo>();
  const layoutMap = new WeakMap<Element, NodeLayout>();

  /** 块与文本元素的公共基类 */
  class LanhuElement extends HTMLElement {
    get info(): SketchNodeInfo | null {
      return infoMap.get(this) ?? null;
    }

    get layout(): NodeLayout {
      return layoutMap.get(this) ?? { position: 'relative' };
    }

    /**
     * 读写配对仅为保留 `style` 的标准类型与读取行为；样式已在构建时落盘，读取不再触发计算。
     */
    get style(): CSSStyleDeclaration {
      return super.style;
    }

    /**
     * linkedom 未实现 CSSOM 的 PutForwards：对 style 的赋值等同赋给 cssText。
     * 与样式计算时机无关，仅为补齐标准行为。
     */
    set style(value: string) {
      this.style.cssText = value;
    }

    getAttribute(name: string): string | null {
      // linkedom 不做属性名小写化；DOM 标准要求 HTML 文档中的元素按 ASCII 小写匹配。
      // 与样式计算时机无关，仅补齐标准行为。
      return super.getAttribute(name.toLowerCase());
    }
  }

  customElements.define('view', class ViewElement extends LanhuElement {});
  customElements.define('text', class TextElement extends LanhuElement {});

  return { document, infoMap, layoutMap, cssVars, warn };
}

/**
 * 样式字典 → style 属性文本。
 *
 * 落盘走属性字符串而不是 CSSOM：值里可能含分号（如 data URI），CSSOM 会截断。
 */
function styleText(style: Record<string, string | number>): string {
  return Object.entries(style)
    .map(([key, value]) => `${key}: ${value};`)
    .join(' ');
}

/** 把样式字典写入元素的 style 属性；空字典不写属性 */
function applyStyle(el: Element, style: Record<string, string | number>): void {
  const text = styleText(style);
  if (text) el.setAttribute('style', text);
}

/** 剥离子树结构，只保留节点自身数据 */
function nodeInfo(node: SketchLayerNode): SketchNodeInfo {
  const { children, level, ...info } = node;
  return info;
}

/** 层类型 → 标签名：text 单独成标签，其余块一律 view */
function tagNameFor(type: string | undefined): string {
  return type === 'text' ? 'text' : 'view';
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
    engine.warn(richTextFallbackReason(node));
    return null;
  }
  const styles = convertTextRunStyles(font, { cssVars: engine.cssVars });
  return contents.map((content, index) => ({ content, style: styles[index] ?? {} }));
}

/** 富文本 run 的 text 元素：只带文本样式，不带布局声明；样式在构建时落盘 */
function buildRunElement(engine: Engine, segment: TextRunSegment): LanhuElement {
  const el = engine.document.createElement('text');
  applyStyle(el, segment.style);
  el.textContent = segment.content;
  return el as unknown as LanhuElement;
}

/** 父级全局原点；null 表示画板根（作为 relative 包含块） */
function buildElement(
  engine: Engine,
  node: SketchLayerNode,
  origin: { left: number; top: number } | null,
): LanhuElement {
  const { document, infoMap, layoutMap } = engine;
  const el = document.createElement(tagNameFor(node.type));
  if (node.id !== undefined) el.setAttribute('lid', node.id);
  // slice 标记可用导出格式，切图下载按 lids 与 format 取图
  const formats: string[] = [];
  if (node.image?.imageUrl) formats.push('png');
  if (node.image?.svgUrl) formats.push('svg');
  if (formats.length > 0) el.setAttribute('slice', formats.join(' '));
  infoMap.set(el, nodeInfo(node));
  // 全局坐标 → 相对父级的偏移；根画板不参与偏移
  const layout: NodeLayout =
    origin === null
      ? { position: 'relative' }
      : {
          position: 'absolute',
          left: (node.left ?? 0) - origin.left,
          top: (node.top ?? 0) - origin.top,
        };
  layoutMap.set(el, layout);
  // 布局已解算，构建时直接把样式写进 style 属性
  applyStyle(el, convertNodeStyle(node, { layout, cssVars: engine.cssVars }).style);
  // 富文本按 run 拆成独立 text 节点：每段只带文本样式；父元素保留首段样式与布局
  if (node.type === 'text') {
    const segments = splitTextRuns(node, engine);
    if (segments) {
      for (const segment of segments) el.appendChild(buildRunElement(engine, segment));
    } else {
      el.textContent = node.font?.content ?? '';
    }
  }
  const self = { left: node.left ?? 0, top: node.top ?? 0 };
  for (const child of node.children) el.appendChild(buildElement(engine, child, self));
  // createHTMLElement 返回基类静态类型；实际实例（customElements.define 注册）已带 info/layout
  return el as unknown as LanhuElement;
}

export interface BuildOptions {
  /**
   * token 绑定值输出为 `var(--token)`，并把整图 token 声明作为 `<style>` 元素
   * 挂到文档 body 首位（与画板根元素并列），同时暴露为 `document.styleElement`。
   */
  cssVars?: boolean;
  /** 源数据异常等不影响构建的警告；缺省时丢弃 */
  onWarning?: (message: string) => void;
}

/** CSS 变量声明 → `:root` 规则文本；空表返回空串 */
function cssVariablesText(variables: Record<string, string>): string {
  const entries = Object.entries(variables);
  if (entries.length === 0) return '';
  const declarations = entries.map(([name, value]) => `  ${name}: ${value};`).join('\n');
  return `\n:root {\n${declarations}\n}`;
}

/** token 声明 → 文档 body 首位的 style 元素，并挂载为 document.styleElement */
function attachTokenStyle(doc: LanhuDocument, variables: Record<string, string>): void {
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

/** 层树 → 虚拟 DOM 树，返回画板根元素（其 ownerDocument 即本画板文档） */
export function buildVirtualDOM(root: SketchLayerNode, options: BuildOptions = {}): LanhuElement {
  const cssVars = options.cssVars === true;
  const engine = createEngine(cssVars, options.onWarning ?? (() => {}));
  const el = buildElement(engine, root, null);
  if (cssVars) attachTokenStyle(engine.document, collectTokenVariables(root, tokenFormatters()));
  engine.document.body.appendChild(el);
  return el;
}

/** 虚拟树 → HTML 字符串（文档 body 内容，含 body 首位的 token 样式表）；样式已随构建落盘 */
export function serialize(root: LanhuElement): string {
  return root.ownerDocument.body.innerHTML;
}
