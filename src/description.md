# 蓝湖产品工具 MCP

用于浏览蓝湖团队与项目、读取产品文档、查看总看板、读取设计图结构和样式、生成 HTML / CSS / Tailwind 代码与导出图层资产。不要凭空猜测 ID；优先从用户提供的 URL 或工具返回结果中获取。

## 从 URL 识别参数

- `project_id` / `pid`：项目 ID
- `image_id`：画板 ID
- `team_id` / `tid`：团队 ID

## 先确定目标

1. 已有 `project_id` 时直接操作该项目。
2. 只有团队信息时，用 `listTeams` 获取团队，再用 `listTeamProjects` 查找项目。
3. 没有项目 ID 时，先用列表工具确认；无法确定时向用户询问。

## 按任务选择工具

- 理解产品：用 `getProjectBoardMap` 看页面分区、文字卡片、连线与评论，理解流程和页面关系，需要时配合 `listProjectImages` / `listProjectSectors`；需要需求细节或原型时，再用 `listProductDocuments` 列出文档，Axure 用 `getProductDocumentPages` / `getProductDocumentPage`，PDF / Office 用 `downloadProductDocuments`。
- 查看和还原设计图：`getDesignVdom` 拿底图、虚拟 DOM 和评论；需要精确数值或筛选时用 `runDesignRuntime`；整图用 `downloadDesignImage`，切图用 `downloadDesignSlice`，任意节点截图用 `getDesignNodeImage`。
- 生成设计图代码： `listProjectImages` / `getProjectBoardMap` 的 `codegen: true` 表示支持转代码功能，使用 `generateDesignCode` 生成 HTML / CSS 或 Tailwind 代码。
- 还原后视觉走查：`compareDesignImage`。

## 文件地址

- 工具返回的文件地址可能是本地绝对路径（stdio 模式），也可能是 HTTP 下载链接（HTTP 模式）。HTTP 模式下未配置 `--public-url` 时地址形如 `<server-url>/files/<id>.<ext>`，把 `<server-url>` 替换成 MCP server 的地址即可用任意 HTTP 客户端下载（不带 `/mcp` 后缀）。
- `getProductDocumentPage` 的 `format: "preview"` 返回 Axure 页面 mapping 地址，把它交给 `npx --yes @swan-lake/mcp axure-server <mapping>` 即可启动本地预览；HTTP 模式下地址形如 `<server-url>/axure/<id>.json`，服务端设置了 `SWAN_LAKE_TOKEN` 时该命令需要同名环境变量。
- `output` / `textOutput` 传 `resource` 时，服务端返回 MCP 资源内容块（blob），需要客户端支持；不支持时请改用 `path` / `file`。
