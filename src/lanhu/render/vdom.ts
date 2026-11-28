/**
 * 虚拟 DOM 层：归一化层树（`SketchLayerNode`）→ linkedom 虚拟 HTML。
 *
 * linkedom 的 customElements registry 是 per-document 的，且同一个类不允许注册到
 * 第二个 registry，因此引擎文档为模块级惰性单例；每棵虚拟树都在该文档下构建，
 * 以游离元素返回（linkedom 对游离子树的 querySelectorAll 可正常工作）。
 *
 * 标签映射：text 层 → `<text>`，其余块层一律 → `<view>`。富文本不拆段：整段文本落在
 * 同一个元素上，元素样式取首段字体属性（与蓝湖标注一致）。
 *
 * 坐标解算：层节点的 left/top 是画板全局坐标，构建时沿父链解算成相对父级的偏移，
 * 以 `layout` 暴露给样式与渲染共用（根画板作为 relative 包含块）。
 *
 * 样式懒计算：构建时不写 style 属性，首次经 `style` 或 `getAttribute('style')` 访问时
 * 才调 convertNodeStyle 并落盘为 style 属性，之后两者都是 linkedom 原生行为（`style`
 * 即该属性的反射）。层节点数据挂 WeakMap，不进 DOM，未访问过样式的树序列化输出干净。
 */
import { parseHTML } from 'linkedom';
import type { SketchNodeInfo } from '../design/model';
import type { SketchLayerNode } from '../design/tree';
import { convertNodeStyle, type NodeLayout } from './style';

/** 引擎元素：linkedom 元素 + 节点自身数据与布局；样式走标准入口 `style` / `getAttribute('style')` */
export type LanhuElement = HTMLElement & {
  /** 节点自身数据（不含子树），供运行时与渲染读取 */
  readonly info: SketchNodeInfo | null;
  readonly layout: NodeLayout;
};

interface Engine {
  document: Document;
  dataMap: WeakMap<Element, SketchLayerNode>;
  infoMap: WeakMap<Element, SketchNodeInfo>;
  layoutMap: WeakMap<Element, NodeLayout>;
}

let engine: Engine | null = null;

function getEngine(): Engine {
  if (engine) return engine;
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
      const { style } = convertNodeStyle(node, { layout: this.layout });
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

  engine = { document, dataMap, infoMap, layoutMap };
  return engine;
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
  node: SketchLayerNode,
  origin: { left: number; top: number } | null,
): LanhuElement {
  const { document, dataMap, infoMap, layoutMap } = getEngine();
  const el = document.createElement(tagNameFor(node.type));
  if (node.id !== undefined) el.setAttribute('lid', node.id);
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
  if (node.type === 'text') el.textContent = node.font?.content ?? '';
  const self = { left: node.left ?? 0, top: node.top ?? 0 };
  for (const child of node.children) el.appendChild(buildElement(child, self));
  // createHTMLElement 返回基类静态类型；实际实例（customElements.define 注册）已带 data/layout
  return el as unknown as LanhuElement;
}

/** 层树 → 虚拟 DOM 树，返回画板根元素（游离于引擎文档之外，可正常 query） */
export function buildVirtualDOM(root: SketchLayerNode): LanhuElement {
  return buildElement(root, null);
}

export interface SerializeOptions {
  /** 为 true 时先触发各元素的懒样式落盘（元素上会多出 style 属性） */
  inlineStyle?: boolean;
}

/** 虚拟树 → HTML 字符串；inlineStyle 时带 style 属性 */
export function serialize(root: LanhuElement, options: SerializeOptions = {}): string {
  if (options.inlineStyle) {
    for (const el of [root, ...root.querySelectorAll<LanhuElement>('view,text')]) {
      void el.style;
    }
  }
  return root.outerHTML;
}
