获取设计图的底图与虚拟 DOM。

默认同时返回底图（`image`）和 vdom（HTML）：先依据底图理解视觉，再用 vdom 定位结构与样式，不要只凭 vdom 直接开始实现。传 `include_image=false` 可只返回 vdom。

`css_vars` 默认开启：递归收集设计中的 token，把 `<style>:root{--token: 值}</style>` 挂到文档上并随 vdom 输出，同时把元素样式中的 token 绑定值写成 `var(--token)`；传 `css_vars=false` 关闭。

元素携带 `lid` 属性标记图层 id；切图元素额外携带 `slice` 属性，值为可用格式（如 `png`、`svg`），可直接用 `downloadDesignSlice` 取图。
