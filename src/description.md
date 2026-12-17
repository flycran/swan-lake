# 蓝湖设计与产品文档 MCP

用于读取蓝湖项目、总看板分组、设计图结构、图层资产和产品文档。不要凭空猜测 ID；优先从用户提供的 URL、已确认的项目数据或工具返回结果中获取。

## 从 URL 识别参数

URL 查询参数可能包含：

- `project_id` / `pid`：项目 ID
- `image_id`：画板 ID
- `team_id` / `tid`：团队 ID

拿到这些 ID 后，根据任务选择对应工具。

## 先确定目标

1. 已有 `project_id` 时直接操作该项目。
2. 只有团队信息时，用 `listTeams` 获取团队，再用 `listTeamProjects` 查找项目。
3. 没有项目 ID 但能通过项目名称或特征判断时，先用列表工具确认；无法确定时向用户询问。

## 理解总看板

需要了解页面分区、功能模块、画板关联或评论位置时，使用 `getProjectBoardMap`。

可以配合 `listProjectImages` 和 `listProjectSectors` 查看画板与目录分组列表。

## 查看和还原设计

选定画板后：

1. 用 `getDesignVdom` 获取设计图详细信息，包括底图、样式、评论等。
2. 需要精确查询、筛选或执行脚本时使用 `runDesignRuntime`。
3. 需要整张画板图片时使用 `downloadDesignImage`。
4. 需要真实切图时使用 `downloadDesignSlice`。
5. 只需要按图层截取参考图时使用 `getDesignNodeImage`。
6. 需要直接生成设计图对应的 HTML / CSS / Tailwind 代码时使用 `generateDesignCode`。

## 对比实现效果

还原 UI 后需要视觉走查时，使用 `compareDesignImage` 比较蓝湖设计图与实现截图，定位差异区域和候选图层。

## 读取产品文档

1. 用 `listProductDocuments` 列出项目文档。
2. Axure 文档用 `getProductDocumentPages` 查看页面目录，用 `getProductDocumentPage` 读取页面。
3. PDF / Word / PPT / Excel 等其他文档用 `downloadProductDocuments` 下载。
