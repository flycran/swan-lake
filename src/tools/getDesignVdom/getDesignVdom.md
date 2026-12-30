获取设计图的底图、虚拟 DOM 和画板评论。

默认同时返回底图（`image`）和 vdom（HTML）。传 `include_image=false` 可只返回 vdom。

`css_vars` 递归收集设计中的 token，把 `<style>:root{--token: 值}</style>` 挂到文档上并随 vdom 输出，同时把元素样式中的 token 绑定值写成 `var(--token)`；传 `css_vars=false` 关闭。

`include_name` / `include_style` 默认都输出。传 `include_name=false` 省略 `name` 属性；传 `include_style=false` 省略元素 `style` 和 token 样式声明。这些选项可减少上下文，仅适合粗略查看层级结构；还原 UI 时保持默认，否则缺少命名和视觉样式。

`comments` 额外返回画板评论：`none` 不返回；`unread`（默认）只返回未读；`read` 只返回已读；`all` 返回全部并额外输出 `read`。评论包含评论人、内容、坐标和日期；`name` 是作者显示名（团队昵称优先，为空时用用户昵称）。已读状态只对根评论有效，回复无法标记已读；已读后默认的 `unread` 不再返回该评论，需显式用 `all` 或 `read` 查看。`x`/`y` 由画板相对百分比换算成**卡片逻辑尺寸**坐标（与 `listProjectImages` 的 `width`/`height` 同系，不是设计坐标）并取整；`lid` 用同一百分比在设计坐标里命中的最近节点。回复 `replies` 只输出评论信息和回复结构，不带坐标与 `lid`。`content` 是归一化后的纯文本：接口 `content_rich_text` 里真实提及的 span（`<span contenteditable="false" lh-user-id="<用户 id>">`）会变成 `@[昵称](用户 id)`（昵称里的 `]`、`\` 会转义成 `\]`、`\\`），普通文本里的 `@xxx` 保持原样；`content_rich_text` 为空或只有 `<br>` 时回退 `content`。`from_self` 表示该评论/回复是否当前登录用户发的。评论 `id` 与写接口一致，可用于 `updateImageComment` / `deleteImageComment` / `createImageComment` 的 `reply_to`；图层 `lid` 可用于 `createImageComment` 的 `lid`（评论挂到该图层右上角）；`updateImageComment` / `deleteImageComment` 只能操作 `from_self` 为 true 的评论。画板评论与总看板评论是两套独立数据，互不可见。

元素携带 `lid` 属性标记图层 id，`name` 属性标记图层名（没有名称时不写该属性）；切图元素额外携带 `slice` 属性，值为 `png`、`svg` 或 `png svg`。可用 `downloadDesignSlice` 按 `lid` 取图；在 `runDesignRuntime` 中用 `document.querySelectorAll('[slice]')` 列出全部可切图层，`[slice~="svg"]` 列出含 SVG 的图层。

画板有两套尺寸，输出末尾的提示会一并给出：设计坐标（vdom 的 `position-x`/`position-y`、1x 底图、`runDesignRuntime`、`compareDesignImage` 用的尺寸）和卡片逻辑尺寸（评论 `x`/`y`、总看板用的尺寸）。两者比例由蓝湖按画板生成、不固定，换算就是乘百分比。

子元素携带 `position-x` / `position-y` 属性，表示相对父节点左上角的偏移（px），已四舍五入为整数。它们是定位查询数据，不是 CSS 样式，也不会参与浏览器渲染；Agent 应据此了解位置并采用合适的布局，不要把这两个属性照抄进生产代码。

富文本（同一 `text` 节点内多段样式）会按段拆成嵌套的 `text` 元素，每段只携带自身文本样式；原 `text` 元素保留首段字体样式与布局。
