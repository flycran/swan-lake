读取 Axure 文档的单个页面。

format 选择：

- preview

返回 `mapping-json-path`（HTTP 模式下是托管在 `<server-url>/axure/` 的下载 URL），使用 `npx --yes @swan-lake/mcp axure-server <mapping-json-path>` 启动本地预览服务，随后可以通过其他浏览器能力访问文档。自由度最高，信息完整保留。但需要 Agent 具备浏览器操作能力。

- screenshot

利用内置浏览器操作能力启动并对内容截图后返回图片（不会启动服务，无法通过url访问）。占用上下文最少，需要提前配置受支持的浏览器。但无交互能力，首屏之外的内容全部无法访问（比如原型中的滚动内容）。

- html

自包含样式，图片与链接指向原始地址，可通过 `textOutput` 以文件或 MCP 资源返回。信息保留较完整，但体积很大，占用大量上下文。
