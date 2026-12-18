在画板虚拟 DOM 上执行 JS，返回所有 console 输出。代码在 async 上下文中执行，可以直接使用顶层 `await`。

不需要用 `(async () => { … })()` 包裹：自调用函数返回的 Promise 不会被等待，其中的异常也不会作为工具异常返回。

虚拟 DOM 是只读的，所有修改都无法保存。

## 入口

`document.artboardElement` 返回画板根元素。

- `document.querySelectorAll('view')` / `querySelectorAll('text')`：按标签查询整个画板（包含画板根）
- `document.querySelector('[lid="图层id"]')`：按图层 id 查询
- `document.querySelectorAll('[name="图层名"]')` / `[name*="图层名"]`：按图层名精确/子串查询；没有名称的图层不写 `name` 属性
- `document.querySelectorAll('[slice]')`：列出所有可切图层
- `document.querySelectorAll('[slice~="svg"]')`：列出含 SVG 的可切图层
- `document.artboardElement.children`：根元素的直接子元素
- `document.elementsFromPoint(x, y)`：按画板坐标返回完整命中栈（从最上层到最下层）
- `document.findByText(text, { exact?: boolean })`：按文本查找图层
- `element.findByText(text, { exact?: boolean })`：在该元素的后代中按文本查找；和 `element.querySelectorAll` 一样不包含元素自身
- `document.elementFromPoint(x, y, level = 1)`：按画板坐标命中第 N 个图层（旧接口，保留）

常规查询优先用 `document.querySelectorAll(...)`；只有需要限定在某个图层子树内时，才用 `element.querySelectorAll(...)` / `element.findByText(...)`。

`slice` 属性值为 `png`、`svg` 或 `png svg`（空格分隔）。优先用 `[slice~="svg"]` / `[slice~="png"]`，不要用 `[slice="svg"]`，因为它不会匹配同时含两种格式的图层。

子元素的 `position-x` / `position-y` 属性是相对父节点左上角的整数偏移（px）。它们是定位查询数据，不是 CSS 样式；可用 `[position-x="24"]` 查询，但不要照抄进生产代码。

`:has-text()` 不是标准 CSS，linkedom 不支持，会抛 `Unknown pseudo-class`；文本查找请用 `document.findByText` / `element.findByText`。图层名中如果包含双引号，写选择器时需要用反斜杠转义（例如 `[name="A \\"quoted\\""]`）。

## view 与 text

文本图层在虚拟 DOM 中是一个 `view` 包含一个或多个 `text`：

```html
<view lid="图层id" name="图层名">
  <text>第一段</text>
  <text>第二段</text>
</view>
```

- `view` 是图层节点，带 `lid`、`name`、位置和尺寸，支持 `info`、`layout`、命中查询和截图。
- `text` 是文本内容节点，只承载文字和文本样式，没有 `lid`、位置和尺寸，不参与命中。富文本的多个 `text` 都属于同一个外层 `view`。
- 定位文本图层用外层 `view` 或 `[lid]`；读取文字用 `text.textContent`。

## CSS 变量

默认（`css_vars=true`）token 绑定值输出为 `var(--token)`，整图 token 声明以 `<style>` 元素挂在 `document` 上，并暴露为 `document.styleElement`；传 `css_vars=false` 或没有任何 token 时该属性为 `undefined`：

- `document.styleElement`：token 样式表节点
- `document.styleElement?.textContent`：原始 CSS 文本
- `document.styleElement?.sheet?.cssRules[0].style.getPropertyValue('--token')`：按 token 名读取

`element.style` 里的值仍是 `var(--token)` 字面量，环境不解析 CSS 级联。

## API

### element.style

标准 `CSSStyleDeclaration`，构建时已写入完整内联样式。常用属性：`width`、`height`、`background`、`border`、`box-shadow`、`font-*`、`color`；定位在 `position-x` / `position-y` 属性上。

### element.layout

`{ position: 'relative' | 'absolute', left?: number, top?: number }`，相对最近父级原点；序列化 HTML 中对应子元素的 `position-x` / `position-y` 整数属性。

### element.getBoundingClientRect

返回画板坐标系中的图层包围盒。返回值实现 `toJSON()`。

### element.lid / name / type / slice / rect

`view` 提供只读便捷属性：

- `element.lid`：图层 id
- `element.name`：图层名；来自 `name` 属性，缺失时为 `undefined`
- `element.type`：`frame` / `shape` / `text` 等源类型
- `element.slice`：`png`、`svg`、`png svg` 或 `undefined`
- `element.rect`：画板坐标系的 `{ x, y, width, height }`
- `element.toJSON()`：返回 `{ lid, name, type, rect, slice? }`；`console.log` 数组时会自动使用该结构

```js
const gear = document.artboardElement.querySelector('[name="设置图标"]');
console.log(gear?.lid, gear?.type, gear?.rect, gear?.slice);
console.log(gear?.toJSON());
```

### document.elementsFromPoint

`document.elementsFromPoint(x, y)` 返回该画板坐标处的完整命中栈，按从最上层到最下层排序。只包含 `view`，`text` 不参与命中；父级只有自身矩形包含坐标才出现。非法坐标返回 `[]`。每一项都是 `view`，可直接读取 `lid`、`name`、`type`、`rect`、`slice`。

```js
const stack = document.elementsFromPoint(24, 24);
console.log(stack);
// [{ lid, name, type, rect, slice? }, ...]
```

### document.findByText

`document.findByText(text, { exact } = {})` 在文本图层中按 `textContent` 查找：默认子串匹配、大小写敏感；`exact: true` 时完全相等。返回匹配的 `view` 数组；空字符串返回 `[]`。

```js
const titles = document.findByText('设置');
const exactTitles = document.findByText('设置', { exact: true });
console.log(titles);
```

### element.findByText

`element.findByText(text, { exact } = {})` 与 `document.findByText` 使用相同的匹配规则，但只在该元素的后代中查找，不包含元素自身；行为与 `element.querySelectorAll` 一致。需要搜索整张画板时用 `document.findByText`。

```js
const nav = document.querySelector('[name="左侧导航"]');
const navTitles = nav?.findByText('设置') ?? [];
```

### document.elementFromPoint

`elementFromPoint(x, y, level = 1)` 返回画板坐标命中的第 N 个图层 `view`。`level` 是命中顺序，不是 DOM 深度。只有图层 `view` 自身矩形包含坐标才参与；`text` 只是文本内容，没有几何信息，不参与命中（见上）。父级不会因祖先关系被补位。非法坐标或超出命中数返回 `null`。需要完整命中栈时用 `document.elementsFromPoint`；旧接口保留以兼容已有脚本。

### console

`console.log / info / warn / error / debug / table`。参数按类型格式化：对象与数组输出 JSON 代码块，标量输出行内代码，`console.table` 输出 Markdown 表格。数组中的 `view` 会通过 `toJSON()` 输出 `{ lid, name, type, rect, slice? }`；需要表格时先 `.map((el) => el.toJSON())`。

### console.crop

```js
await console.crop(el);
```

对元素进行截图，必须使用 `await` 关键字。裁剪结果按图层的 1x 尺寸返回。

### element.info（兜底）

图层自身源数据（只读）：`id`、`name`、`type`、`left`、`top`、`width`、`height`、`image`、`fills`、`borders`、`shadow`、`font`、`radius` 等。字段形态来自蓝湖内部模型，仅在上面 API 不足以取数时使用。
