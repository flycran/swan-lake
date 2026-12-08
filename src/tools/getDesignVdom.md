获取设计图的底图与虚拟 DOM。

默认同时返回底图（`image`）和 vdom（HTML）。传 `include_image=false` 可只返回 vdom。底图固定为 1x，用于看图和定位，目测像素可以直接当作画板设计坐标；导出类工具仍默认 2x。

`css_vars` 默认开启：递归收集设计中的 token，把 `<style>:root{--token: 值}</style>` 挂到文档上并随 vdom 输出，同时把元素样式中的 token 绑定值写成 `var(--token)`；传 `css_vars=false` 关闭。

元素携带 `lid` 属性标记图层 id，携带 `name` 属性标记图层名（没有名称时不写该属性）；切图元素额外携带 `slice` 属性，值为 `png`、`svg` 或 `png svg`。可直接用 `downloadDesignSlice` 取图；在 `runDesignRuntime` 中可用 `document.querySelectorAll('[slice]')` 列出全部可切图层，用 `document.querySelectorAll('[slice~="svg"]')` 列出含 SVG 的图层。

富文本（同一 `text` 节点内多段样式）会按段拆成嵌套的 `text` 元素，每段只携带自身文本样式；原 `text` 元素保留首段字体样式与布局。
