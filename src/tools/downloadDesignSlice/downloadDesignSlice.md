下载切图
一次可传多个图层 `lid`；省略 `lids` 时按设计源树顺序导出整张画板的全部切图，重复 `lid` 照常逐个导出。
只处理带切图资源的图层，可先用 `runDesignRuntime` 的 `[slice]` / `[slice~="svg"]` 查询；
`format` 支持 `png`（默认）、`svg`、`auto`：`auto` 在该图层有 SVG 资源时导出 SVG，否则导出 PNG；
PNG 源不是 2x（1x/3x/4x）时会重采样到目标倍率；
SVG 是矢量，原样返回。`output=path` 时以文件返回（stdio 模式是本地绝对路径，HTTP 模式是下载 URL）；`output=resource` 时返回 MCP 资源内容块（blob），需要客户端支持。
单个图层失败不影响其它图层，失败项在提示里列出。
