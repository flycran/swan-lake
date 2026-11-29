/**
 * 虚拟 DOM 层：层树 → linkedom 虚拟 HTML。
 *
 * linkedom 的 customElements registry 是 per-document 的，且同一个类不能注册到第二个
 * registry，因此每个画板构建时创建独立 document 并现场定义元素类。
 */
import { parseHTML } from 'linkedom';
import type { SketchNodeInfo } from '../design/model';
import type { SketchLayerNode } from '../design/tree';
import { convertNodeStyle, type NodeLayout, tokenFormatters } from './style';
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
}

/** 每个画板独立创建文档与元素类，避免跨画板共享 customElements registry */
function createEngine(cssVars: boolean): Engine {
  const { document, customElements, HTMLElement } = parseHTML(
    '<!DOCTYPE html><html><head></head><body></body></html>',
  );
  const dataMap = new WeakMap<Element, SketchLayerNode>();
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

    #styled = false;

    /**
     * 首次访问时把样式落盘为 style 属性。落盘后声明由 linkedom 从属性字符串解析，
     * 值内含分号（如 data URI）时 `style` 对象会截断，属性字符串保持完整。
     */
    #flushStyle(): void {
      if (this.#styled) return;
      this.#styled = true;
      // 已显式写入的 style 属性不被懒计算覆盖
      const node = dataMap.get(this);
      if (!node || this.hasAttribute('style')) return;
      const { style } = convertNodeStyle(node, { layout: this.layout, cssVars });
      const text = Object.entries(style)
        .map(([key, value]) => `${key}: ${value};`)
        .join(' ');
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

  return { document, dataMap, infoMap, layoutMap };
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
  // 富文本不拆段：整段文本落在同一元素，样式取首段字体（与蓝湖标注一致）
  if (node.type === 'text') el.textContent = node.font?.content ?? '';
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
  const engine = createEngine(cssVars);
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
