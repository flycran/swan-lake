将画板生成 HTML / CSS 代码，或 Tailwind 工具类 HTML。

使用画板最新的设计图转代码（DDS）元数据生成代码，不自行推断图层布局。生成结果按结构层和样式层拆分：

- `format=css`（默认）：返回 HTML 和 CSS 两个代码块；
- `format=inline`：把样式写回节点的 `style` 属性，只返回 HTML。
- `format=tailwind`：使用 twirlwind 把样式声明转换成精确的 Tailwind 工具类，只返回 HTML。

`textOutput` 控制文本输出位置：默认 `inline` 直接返回代码块；传 `file` 时通过 `ToolResult.file` 保存到本地文件并返回路径。

Tailwind 输出优先保留精确值：颜色不做近似匹配，不能精确使用标准工具类时使用 arbitrary value 或 arbitrary property 兜底；如果仍无法无损转换则直接返回错误，不会静默丢失样式。

文本节点输出为 `span`，图片节点输出为 `img`，其他容器输出为 `div`。图片 `src` 来自 code 元数据，会保留静态切图地址或动态绑定表达式。

只有已开启设计图转代码且当前版本存在可用 schema 的画板可以使用；未开启或当前版本不可用时会返回错误。
