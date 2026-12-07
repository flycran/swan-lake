在画板虚拟 DOM 上执行 JS，返回所有 console 输出。

## 入口

`document.artboardElement` 返回画板根元素。

- `document.artboardElement.querySelector('view')` / `querySelectorAll('text')`：按标签查询
- `document.artboardElement.querySelector('[lid="图层id"]')`：按图层 id 查询
- `document.artboardElement.children`：子元素集合

富文本拆出的段元素同样是 `text` 标签，但没有对应图层：不带 `info`、`layout` 等图层级
API，也不带 `lid`；按图层定位时优先用 `[lid]` 选择器。

切图元素额外带 `slice` 属性，值为可用格式（如 `png svg`）。

## CSS 变量

默认（`css_vars=true`）token 绑定值输出为 `var(--token)`，整图 token 声明以 `<style>` 元素挂在 `document` 上（body 首位，与画板根元素并列），并暴露为 `document.styleElement`；传 `css_vars=false` 或没有任何 token 时该属性为 `undefined`：

- `document.styleElement`：token 样式表节点
- `document.styleElement?.textContent`：原始 CSS 文本
- `document.styleElement?.sheet?.cssRules[0].style.getPropertyValue('--token')`：按 token 名读取

`element.style` 里的值仍是 `var(--token)` 字面量，环境不解析 CSS 级联。

## API

### element.style

标准 `CSSStyleDeclaration`，构建时已写入完整内联样式。常用属性：`width`、`height`、`transform`、`position`、`background`、`border`、`box-shadow`、`font-*`、`color`。

### element.layout

`{ position: 'relative' | 'absolute', left?: number, top?: number }`，相对最近父级原点。
富文本 run 没有图层级布局，不提供 `layout`。

### element.getBoundingClientRect

返回画板坐标系中的图层包围盒。虚拟 DOM 没有真实排版引擎，几何值来自构建时解算的图层
尺寸与位置；富文本 run 不携带图层级包围盒。返回值实现 `toJSON()`，可直接参与
`JSON.stringify` 与 console 输出。

### console

`console.log / info / warn / error / debug / table`。参数按类型格式化：对象与数组输出 JSON 代码块，标量输出行内代码，`console.table` 输出 Markdown 表格。

### element.info（兜底）

图层自身源数据（只读）：`id`、`name`、`type`、`left`、`top`、`width`、`height`、`image`、`fills`、`borders`、`shadow`、`font`、`radius` 等。字段形态来自蓝湖内部模型，仅在上面 API 不足以取数时使用。
