在画板虚拟 DOM 上执行 JS，返回所有 console 输出。

## 推荐用法（按优先级）

1. **`element.style`** —— 优先用它读取渲染样式。返回标准 `CSSStyleDeclaration`，与最终渲染一致，尺寸、定位、字体、颜色都在这里。
2. **`element.layout`** —— 需要相对父级的定位时使用。`{ position, left, top }` 已由虚拟 DOM 解算，不要再从源数据手算坐标。
3. **`console.*`** —— 必须通过 console 输出结果；本工具只返回 console 内容。`console.table` 会转成 Markdown 表格。
4. **`element.info`** —— 兜底。前面几项拿不到所需字段时才读原始图层数据，避免直接依赖源字段形态。

## 入口

`document.artboardElement` 返回画板根元素（`root` 是等价别名）。它与下文 `document.styleElement` 都是本运行时注入的非标准属性，不是浏览器标准 DOM 接口：

- `document.artboardElement.querySelector('view')` / `querySelectorAll('text')`：按标签查询
- `document.artboardElement.querySelector('[lid="图层id"]')`：按图层 id 查询
- `document.artboardElement.children`：子元素集合

富文本拆出的段元素同样是 `text` 标签，但没有对应图层：`info` 为 `null`，也不带 `lid`；按图层定位时优先用 `[lid]` 选择器。

切图元素额外带 `slice` 属性，值为可用格式（如 `png svg`）。

## CSS 变量（默认开启）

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

### console

`console.log / info / warn / error / debug / table`。参数按类型格式化：对象与数组输出 JSON 代码块，标量输出行内代码，`console.table` 输出 Markdown 表格。

### element.info（兜底）

图层自身数据（只读）：`id`、`name`、`type`、`left`、`top`、`width`、`height`、`image`、`fills`、`borders`、`shadow`、`font`、`radius` 等。字段形态来自蓝湖内部模型，仅在上面 API 不足以取数时使用。
