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
- 写评论：总看板评论用 `createBoardComment` / `updateBoardComment` / `deleteBoardComment`，画板评论用 `createImageComment` / `updateImageComment` / `deleteImageComment`（两套评论互不可见；读评论分别用 `getProjectBoardMap` 和 `getDesignVdom`）。评论正文里的 @ 提及写成 `@[昵称](用户 id)`，用户 id 用 `searchTeamUsers` 查。
