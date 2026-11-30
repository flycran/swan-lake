/**
 * 虚拟 DOM 层：层树 → linkedom 虚拟 HTML。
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

/** 引擎元素：linkedom 元素 + 节点自身数据与布局；样式走标准入口 `style` / `getAttribute('style')` */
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
  dataMap: WeakMap<Element, SketchLayerNode>;
  infoMap: WeakMap<Element, SketchNodeInfo>;
  layoutMap: WeakMap<Element, NodeLayout>;
  /** 富文本 run 元素的文本样式：无层节点，样式在构建时算好，仍按需落盘 */
  runStyleMap: WeakMap<Element, Record<string, string | number>>;
  cssVars: boolean;
  /** 数据异常但不影响构建的警告 */
  warn: (message: string) => void;
}

/** 每个画板独立创建文档与元素类，避免跨画板共享 customElements registry */
function createEngine(cssVars: boolean, warn: (message: string) => void): Engine {
  const { document, customElements, HTMLElement } = parseHTML(
    '<!DOCTYPE html><html><head></head><body></body></html>',
  );
  const dataMap = new WeakMap<Element, SketchLayerNode>();
  const infoMap = new WeakMap<Element, SketchNodeInfo>();
  const layoutMap = new WeakMap<Element, NodeLayout>();
  const runStyleMap = new WeakMap<Element, Record<string, string | number>>();

  /** 块与文本元素的公共基类 */
  class LanhuElement extends HTMLElement {
    get info(): SketchNodeInfo | null {
      return infoMap.get(this) ?? null;
    }

    get layout(): NodeLayout {
      return layoutMap.get(this) ?? { position: 'relative' };
    }

    #styled = false;

    /**
     * 首次访问时把样式落盘为 style 属性。落盘后声明由 linkedom 从属性字符串解析，
     * 值内含分号（如 data URI）时 `style` 对象会截断，属性字符串保持完整。
     */
    #flushStyle(): void {
      if (this.#styled) return;
      this.#styled = true;
      // 已显式写入的 style 属性不被懒计算覆盖
      if (this.hasAttribute('style')) return;
      // 富文本 run 元素没有层节点，直接取构建时算好的文本样式
      const runStyle = runStyleMap.get(this);
      if (runStyle) {
        const text = styleText(runStyle);
        if (text) this.setAttribute('style', text);
        return;
      }
      const node = dataMap.get(this);
      if (!node) return;
      const text = styleText(convertNodeStyle(node, { layout: this.layout, cssVars }).style);
      if (text) this.setAttribute('style', text);
    }

    get style(): CSSStyleDeclaration {
      this.#flushStyle();
      return super.style;
    }

    /** linkedom 未实现 CSSOM 的 PutForwards：对 style 的赋值等同赋给 cssText */
    set style(value: string) {
      this.style.cssText = value;
    }

    getAttribute(name: string): string | null {
      // linkedom 不做属性名小写化；DOM 标准要求 HTML 文档中的元素按 ASCII 小写匹配
      const key = name.toLowerCase();
      if (key === 'style') this.#flushStyle();
      return super.getAttribute(key);
    }
  }

  customElements.define('view', class ViewElement extends LanhuElement {});
  customElements.define('text', class TextElement extends LanhuElement {});

  return { document, dataMap, infoMap, layoutMap, runStyleMap, cssVars, warn };
}

/** 样式字典 → style 属性文本 */
function styleText(style: Record<string, string | number>): string {
  return Object.entries(style)
    .map(([key, value]) => `${key}: ${value};`)
    .join(' ');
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

/** 富文本 run 的 text 元素：只带文本样式，不带布局声明 */
function buildRunElement(engine: Engine, segment: TextRunSegment): LanhuElement {
  const el = engine.document.createElement('text');
  engine.runStyleMap.set(el, segment.style);
  el.textContent = segment.content;
  return el as unknown as LanhuElement;
}

/** 父级全局原点；null 表示画板根（作为 relative 包含块） */
function buildElement(
  engine: Engine,
  node: SketchLayerNode,
  origin: { left: number; top: number } | null,
): LanhuElement {
  const { document, dataMap, infoMap, layoutMap } = engine;
  const el = document.createElement(tagNameFor(node.type));
  if (node.id !== undefined) el.setAttribute('lid', node.id);
  // slice 标记可用导出格式，切图下载按 lids 与 format 取图
  const formats: string[] = [];
  if (node.image?.imageUrl) formats.push('png');
  if (node.image?.svgUrl) formats.push('svg');
  if (formats.length > 0) el.setAttribute('slice', formats.join(' '));
  dataMap.set(el, node);
  infoMap.set(el, nodeInfo(node));
  // 全局坐标 → 相对父级的偏移；根画板不参与偏移
  layoutMap.set(
    el,
    origin === null
      ? { position: 'relative' }
      : {
          position: 'absolute',
          left: (node.left ?? 0) - origin.left,
          top: (node.top ?? 0) - origin.top,
        },
  );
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

export interface SerializeOptions {
  /** 为 true 时先触发各元素的懒样式落盘（元素上会多出 style 属性） */
  inlineStyle?: boolean;
}

/** 虚拟树 → HTML 字符串（文档 body 内容，含 body 首位的 token 样式表） */
export function serialize(root: LanhuElement, options: SerializeOptions = {}): string {
  if (options.inlineStyle) {
    for (const el of [root, ...root.querySelectorAll<LanhuElement>('view,text')]) {
      void el.style;
    }
  }
  return root.ownerDocument.body.innerHTML;
}
