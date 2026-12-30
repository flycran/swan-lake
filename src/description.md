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
- 当前登录用户：`getCurrentUser` 获取用户昵称和团队昵称；评论输出里的 `from_self` 标出当前用户发的评论。
- 消息通知：消息中心里都是系统通知（文档创建、设计图上传、评论创建/更新/删除等）。`getUnreadMessageCount` 获取未读通知数量，`listMessages` 列出通知消息（不限定板块或模板，可用 `template_type` 等参数过滤）；未读数量同时以资源 `swan-lake://messages/unread-count` 提供，服务端定时轮询。消息已读与评论已读是两套状态，互不影响。
