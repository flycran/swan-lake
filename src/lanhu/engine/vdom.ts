/**
 * 虚拟 DOM 层：归一化层树（`SketchLayerNode`）→ linkedom 虚拟 HTML。
 *
 * linkedom 的 customElements registry 是 per-document 的，且同一个类不允许注册到
 * 第二个 registry，因此引擎文档为模块级惰性单例；每棵虚拟树都在该文档下构建，
 * 以游离元素返回（linkedom 对游离子树的 querySelectorAll 可正常工作）。
 *
 * 标签映射：text 层 → `<text>`，其余块层一律 → `<view>`。
 *
 * 坐标解算：层节点的 left/top 是画板全局坐标，构建时沿父链解算成相对父级的偏移，
 * 以 `layout` 暴露给样式与渲染共用（根画板作为 relative 包含块）。
 *
 * 样式懒计算：构建时不写 style 属性，元素 `css` 首次访问时才调 convertNodeStyle
 * 并 memo（附带 `layout` 定位）。层节点数据挂 WeakMap，不进 DOM，保证序列化输出干净。
 */
import { parseHTML } from 'linkedom';
import type { SketchLayerNode } from '../design-tree';
import { convertNodeStyle, type NodeLayout } from '../sketch-style';

/** 引擎元素：linkedom Element + 懒数据、布局与懒样式访问器 */
export type LanhuElement = Element & {
  readonly data: SketchLayerNode | null;
  readonly css: Record<string, string | number>;
  readonly layout: NodeLayout;
};

interface Engine {
  document: Document;
  dataMap: WeakMap<Element, SketchLayerNode>;
  layoutMap: WeakMap<Element, NodeLayout>;
}

let engine: Engine | null = null;

function getEngine(): Engine {
  if (engine) return engine;
  const { document, customElements, HTMLElement } = parseHTML(
    '<!DOCTYPE html><html><head></head><body></body></html>',
  );
  const dataMap = new WeakMap<Element, SketchLayerNode>();
  const layoutMap = new WeakMap<Element, NodeLayout>();

  /** 块与文本元素的公共基类 */
  class LanhuElement extends HTMLElement {
    get data(): SketchLayerNode | null {
      return dataMap.get(this) ?? null;
    }

    get layout(): NodeLayout {
      return layoutMap.get(this) ?? { position: 'relative' };
    }

    #css: Record<string, string | number> | null = null;

    get css(): Record<string, string | number> {
      this.#css ??= this.data ? convertNodeStyle(this.data, { layout: this.layout }).style : {};
      return this.#css;
    }
  }

  customElements.define('view', class ViewElement extends LanhuElement {});
  customElements.define('text', class TextElement extends LanhuElement {});

  engine = { document, dataMap, layoutMap };
  return engine;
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
  const { document, dataMap, layoutMap } = getEngine();
  const el = document.createElement(tagNameFor(node.type));
  if (node.id !== undefined) el.setAttribute('lid', node.id);
  dataMap.set(el, node);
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
  // createHTMLElement 返回基类静态类型；实际实例（customElements.define 注册）已带 data/css/layout
  return el as unknown as LanhuElement;
}

/** 层树 → 虚拟 DOM 树，返回画板根元素（游离于引擎文档之外，可正常 query） */
export function buildVirtualDOM(root: SketchLayerNode): LanhuElement {
  return buildElement(root, null);
}

export interface SerializeOptions {
  /** 为 true 时把懒样式落盘为 style 属性（有副作用：会改写树上的 style 属性） */
  inlineStyle?: boolean;
}

/** 虚拟树 → HTML 字符串；inlineStyle 时把 css 字典写进 style 属性再序列化 */
export function serialize(root: LanhuElement, options: SerializeOptions = {}): string {
  if (options.inlineStyle) {
    for (const el of [root, ...root.querySelectorAll('view,text')]) {
      const inline = Object.entries((el as LanhuElement).css)
        .map(([key, value]) => `${key}:${value}`)
        .join(';');
      if (inline) el.setAttribute('style', inline);
    }
  }
  return root.outerHTML;
}
