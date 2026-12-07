在画板虚拟 DOM 上执行 JS，返回所有 console 输出。

虚拟 DOM 是只读的，所有修改都无法保存

## 入口

`document.artboardElement` 返回画板根元素。

- `document.artboardElement.querySelector('view')` / `querySelectorAll('text')`：按标签查询
- `document.artboardElement.querySelector('[lid="图层id"]')`：按图层 id 查询
- `document.artboardElement.children`：子元素集合
- `document.elementFromPoint(x, y, level = 1)`：按画板坐标命中元素

按图层定位时优先用 `[lid]` 选择器。

切图元素额外带 `slice` 属性，值为可用格式（如 `png svg`）。

## CSS 变量

默认（`css_vars=true`）token 绑定值输出为 `var(--token)`，整图 token 声明以 `<style>` 元素挂在 `document` 上，并暴露为 `document.styleElement`；传 `css_vars=false` 或没有任何 token 时该属性为 `undefined`：

- `document.styleElement`：token 样式表节点
- `document.styleElement?.textContent`：原始 CSS 文本
- `document.styleElement?.sheet?.cssRules[0].style.getPropertyValue('--token')`：按 token 名读取

`element.style` 里的值仍是 `var(--token)` 字面量，环境不解析 CSS 级联。

## API

### element.style

标准 `CSSStyleDeclaration`，构建时已写入完整内联样式。常用属性：`width`、`height`、`transform`、`position`、`background`、`border`、`box-shadow`、`font-*`、`color`。

### element.layout

`{ position: 'relative' | 'absolute', left?: number, top?: number }`，相对最近父级原点。

### element.getBoundingClientRect

返回画板坐标系中的图层包围盒。返回值实现 `toJSON()`。

### document.elementFromPoint

`elementFromPoint(x, y, level = 1)` 返回画板坐标命中的第 N 层元素。`level` 是命中栈
序号，不是 DOM 深度。只有元素自身矩形包含坐标才参与；父级不会因祖先关系被补位。
文本内容元素按外层文本图层的内容框参与命中。非法坐标或超出命中数返回 `null`。

### console

`console.log / info / warn / error / debug / table`。参数按类型格式化：对象与数组输出 JSON 代码块，标量输出行内代码，`console.table` 输出 Markdown 表格。

### console.crop

```js
await console.crop(el);
```

对元素进行截图，必须使用`await`关键字。

### element.info（兜底）

图层自身源数据（只读）：`id`、`name`、`type`、`left`、`top`、`width`、`height`、`image`、`fills`、`borders`、`shadow`、`font`、`radius` 等。字段形态来自蓝湖内部模型，仅在上面 API 不足以取数时使用。
