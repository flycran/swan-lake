# 工具设计

本文面向想深入了解 Swan Lake 工具为什么这样设计的读者，介绍能力分层、关键取舍和约定。工具的参数和返回值由工具定义直接提供给 Agent，这里不再逐个罗列。

## 定位

Swan Lake 是蓝湖产品工具，而不只是设计图读取器。团队、项目、总看板、评论、产品文档、设计图和转代码能力都在同一个蓝湖工作区里，Agent 要完成一个产品任务（理解需求、还原页面、生成代码、走查实现），需要在它们之间来回跳转。把这些能力放进同一个 MCP server，Agent 才能从一个蓝湖链接出发自主找到需要的信息，而不是让用户手动找 ID、复制文档内容。

设计图是其中最重要、最复杂的一块，所以下面的篇幅也最多。

## 能力分层

Agent 根据任务选择其中一组工具，组内按需深入：

- **定位项目**：`listTeams` → `listTeamProjects` → `listProjectSectors` / `listProjectImages`。用户没给 ID 时从这里开始，产出 `project_id` 和 `image_id`，其余所有工具都用这两个 ID。
- **理解产品**：`getProjectBoardMap` 看页面分区、文字卡片、连线与评论，理解产品流程和页面关系；需要需求细节或原型时再读 `listProductDocuments` → `getProductDocumentPages` / `getProductDocumentPage`，PDF / Office 用 `downloadProductDocuments`。总看板和产品文档可能互补，总看板也可能直接承担流程说明。
- **读设计图**：`getDesignVdom` 拿底图、虚拟 DOM 和评论；要精确数值时 `runDesignRuntime`；要资产时 `downloadDesignImage` / `downloadDesignSlice` / `getDesignNodeImage`。后两类工具按 `getDesignVdom` 输出的 `lid` 导出或截图，`downloadDesignSlice` 省略 `lids` 时导出整张画板的全部切图。
- **设计图转代码**：`generateDesignCode` 直接按蓝湖的转代码元数据生成 HTML / CSS / Tailwind；画板需已开启该能力。
- **走查**：`compareDesignImage`。输入是设计图和实现截图，输出的候选 `lid` 可以回到 `getDesignVdom` / `runDesignRuntime` 看样式。
- **消息通知**：消息中心里都是系统通知；`getUnreadMessageCount` / `listMessages` 读消息中心的通知（不限定板块或模板）；标记已读（需 `--write`）用 `markAllMessagesRead`（只标消息，不影响评论已读）和 `markCommentRead`（标画板根评论自己的已读，回复无法标记）；未读数量同时作为 MCP 资源提供并定时轮询。
- **写评论**（需启动加 `--write`）：总看板评论用 `createBoardComment` / `updateBoardComment` / `deleteBoardComment`，画板评论用 `createImageComment` / `updateImageComment` / `deleteImageComment`；读评论仍走 `getProjectBoardMap`（总看板）和 `getDesignVdom`（画板）。`createImageComment` 传图层 `lid` 就能把评论挂到该图层右上角，`x`/`y`（卡片逻辑尺寸）是兜底。两套评论互不可见；正文里的 @ 提及统一写成 `@[昵称](用户 id)`，用户 id 是 UUID，用 `searchTeamUsers` 查（昵称优先用团队昵称 `nickname`，为空时用用户昵称 `username`）。

定位项目是多数任务的前置；总看板和产品文档共同构成产品资料，设计图用于查看具体页面；设计图转代码和走查都以具体画板为起点。

### 浏览：列表工具

列表工具只返回定位所需的字段（`id` + `name`），不暴露角色、席位等对后续操作无用的账号字段。它们共用分页、搜索和 `text_offset` 参数。`listProjectImages` 只返回设计画板，过滤文字卡片和链接卡片；总看板报告仍保留卡片用于还原完整页面关系。

### 设计：先看图，再读结构，最后精确查询

`getDesignVdom` 一次调用同时返回两样东西：

- **底图**：1x 的整张画板 PNG。LLM 先看图建立整体印象，目测的像素坐标直接等于设计坐标。
- **虚拟 DOM**：整张画板的结构和计算样式，以 HTML 形式输出。看完图想知道某个区域由哪些图层组成、各自的样式是什么，直接读这段 HTML 即可。

两者已经在上下文里，大多数还原任务到这一步就够了。只有需要精确数值、批量筛选或计算时（比如「列出所有字号 ≥ 24 的文本」），才用 `runDesignRuntime` 写脚本，只把计算结果读进上下文。

## 虚拟 DOM

蓝湖接口返回的是各设计工具的源 JSON。Swan Lake 在读取时把它归一化为类 HTML 节点：

- `view` 是图层，带 `lid`（图层 id）、`name`（图层名，没有就不写）、位置尺寸和计算后的 `style`。
- `text` 是文本内容节点，只承载文字和文本样式，没有几何信息。富文本按样式段拆成多个 `text`。
- `slice="png | svg | png svg"` 标记可切图层。
- 子元素的 `position-x` / `position-y` 属性表示相对父节点的整数偏移，用于理解位置，不是让 Agent 照抄的布局方案。
- `css_vars` 开启时，设计 token 以 `:root { --token: 值 }` 输出，元素样式里写 `var(--token)`，Agent 可以直接得到一套设计变量。

归一化是 Swan Lake 的核心价值：LLM 按 DOM 语义理解布局，和它在蓝湖面板看到的一致；Figma、MasterGo 等不同来源的差异在这一层被吸收。

## `lid`：图层查询与导出的公共标识

`lid` 来自蓝湖的图层 id，在 `getDesignVdom` 的 HTML、`runDesignRuntime` 的 `element.lid`、`downloadDesignSlice` / `getDesignNodeImage` 的入参里是同一个值。Agent 看到它之后，可以直接用于导出和截图，不需要再换算。

设计图转代码不使用 `lid`，而是直接按画板生成整页代码。

## `runDesignRuntime`

整棵图层树可能有几百上千个节点，全部塞进上下文既贵又难读。运行时让 Agent 写一段脚本，在虚拟 DOM 上查询、计算，只返回 `console` 输出。

- 不启动浏览器，毫秒级启动；DOM 是只读的。
- API 对齐浏览器 DOM：`querySelectorAll`、`getBoundingClientRect` 等，Agent 已有的 DOM 知识可以直接复用。
- 额外提供设计场景需要的能力：`document.findByText`、`document.elementsFromPoint`（完整命中栈）、`console.crop`。

完整 API 说明见 [`runDesignRuntime.md`](../src/tools/runDesignRuntime/runDesignRuntime.md)。

## 坐标与倍率

坐标有两套，单位都是 px，比例由蓝湖按画板生成、不固定（同一项目里也可能不同）。

- **设计坐标**：设计源画板的尺寸（如 1440×1160）。底图默认 1x，像素和设计坐标 1:1，LLM 目测的像素坐标可以直接当设计坐标用；虚拟 DOM 的 `position-x`/`position-y`、`runDesignRuntime`、`compareDesignImage`、切图都用这套。
- **卡片逻辑尺寸**：画板在总看板和评论里的尺寸（如 360×290，等于 `listProjectImages` 的 `width`/`height`）。总看板的卡片坐标、`createBoardComment`、画板评论的 `x`/`y` 用这套。

两套之间只差百分比：评论的 `position_x`/`position_y` 是 0~1，乘哪套尺寸就是哪套坐标。`getDesignVdom` 的输出会用提示给出两个尺寸，写画板评论用卡片逻辑尺寸。

- 切图和节点截图默认 2x：源切图通常是 2x / 3x，2x 是画质和体积的平衡；`scale` 可以显式改倍率，源不是目标倍率时重采样。SVG 是矢量，原样返回。

## 输出约定

- 图片默认作为 MCP image 内容返回，Agent 直接看；`output: "path"` 写入系统临时目录的 `swan-lake/file/` 并返回绝对路径，适合让用户打开或给其它工具用。
- 批量导出时单个图层失败不影响其它图层，失败项以文本列出。
- 响应超长被客户端拒绝时，`text_offset` 可以跳过开头 N 个字符重试；JSON 结构会被破坏，所以只作为兜底。
- 所有工具都接受通用入参 `no_cache`：传 `no_cache: true` 时本次调用跳过响应缓存读取，直接请求上游并用新响应刷新缓存；不传时正常命中缓存（GET 与读型 POST 默认缓存 10 分钟）。

## 产品资料

### 总看板

`getProjectBoardMap` 把总看板上的画板、文字卡片与链接卡片按位置组织成「区域 → 邻近组 → 行」，并附带画板间连线和评论，回答「产品由哪些页面组成、流程怎么推进、页面之间有什么关联」。

有些项目会直接用文字卡片和连线在总看板上描述流程，这时它能替代或补充产品文档。没有文档时以总看板为主，有文档时再用文档补足规则和原型细节。

输出是 Markdown 而不是 JSON，因为它主要是给 LLM 和人直接阅读的结构化文本，筛选后也不会重新编号，`G1` 在全量和筛选结果里是同一个组。

聚类依赖设计师按视觉关系摆放画板，摆放随意时自动分组不一定准确。

### 产品文档

项目里的 PRD / 原型分两类：

- **Axure**：可以读页面目录、页面 HTML（样式内联，不需要浏览器）和整页截图。Agent 一般先看目录，再按页读截图或 HTML。
- **PDF / Word / PPT / Excel**：只下载源文件到临时目录，内容解析交给本地工具。

页面截图需要 Chromium。Swan Lake 不自动探测系统浏览器，只使用 Playwright 管理的 Chromium 或用户显式指定的浏览器：自动探测带来的版本和行为不确定性，比省下的一次配置更麻烦。浏览器不可用时，`output: "html"` 是无浏览器路径。

## 设计图转代码

`generateDesignCode` 直接读取蓝湖为画板生成的转代码元数据，转换成 HTML 与样式。它不从虚拟 DOM 反推布局，虚拟 DOM 与转代码是两条独立路径：前者用于理解设计，后者用于直接产出代码。因此只有已在蓝湖开启设计图转代码的画板可以使用该工具。

画板是否支持转代码可以提前识别：`listProjectImages` 和 `getProjectBoardMap` 会请求 `dds_status=1`，对已开启该功能的画板输出 `codegen: true`；`getDesignVdom` 遇到支持转代码的画板也会在结果末尾追加提示。Agent 不需要先试错调用 `generateDesignCode`。

转换结果分成结构层和样式层：结构层决定标签层级，样式层保存归一化后的 CSS 声明；`format` 决定如何组合两者。`tailwind` 使用精确值转换，颜色不做近似匹配，必要时回退到任意值或任意属性，仍无法无损表达时直接报错。

## 设计走查

`compareDesignImage` 用 pixelmatch 比较设计图和实现截图，返回差异比例、差异包围盒、3×3 分布、Top 差异区域及候选 `lid`，并附差异图。Agent 拿到 `lid` 后回到 `getDesignVdom` / `runDesignRuntime` 看该图层的样式，形成走查闭环。

对比前只按宽度对齐：两张图缩放到同一宽度，顶部对齐后取较小的缩放高度参与对比，不做拉伸。宽高比不一致时拉伸几乎一定是错的，因此没有强制拉伸的选项；宽度不一致只会得到一条提醒，高度多出的部分直接不计入对比。

默认忽略抗锯齿，文本渲染差异可能误报，用 `ignore_regions` 排除动态内容。

## 消息通知

消息中心里的消息都是系统通知：创建文档、上传设计图、创建/更新/删除评论等事件都会各产生一条通知，不存在独立的评论通知功能。

消息中心按板块分：

- 产品：产品文档（`template_type=product`）、产品评论（`comment_product`）
- 设计：设计图（`image`）、设计图评论（`comment_image`）
- 资源库：`bookmark`

消息工具默认读取、统计和标记全部消息，不再固定 `template_type=comment_image`；需要缩小范围时可传 `template_type`（如 `image` / `comment_image` / `product` / `comment_product` / `bookmark`），也可用 `source_type` / `project_id` / `team_id` 限定。

消息已读与评论已读是两套互不相通的状态：

- **消息的已读**：`markAllMessagesRead`（需 `--write`）调 `POST /api/msg_center/server/mark_read`（`read_all: true`），只减少未读通知数，不会把评论标记为已读；`getUnreadMessageCount` 和 `listMessages` 读的就是这套状态。
- **评论的已读**：`markCommentRead`（需 `--write`）调 `PUT /api/project/comment` 的 `read: true` 分支，改的是画板根评论的 `read` 字段；只对根评论有效，回复无法标记已读。已读后 `getDesignVdom` 默认的 `comments: 'unread'` 不再返回该评论，需显式传 `comments: 'all'` 或 `'read'` 查看。

未读数量同时注册为 MCP 资源 `swan-lake://messages/unread-count`。服务端启动后按 `--poll-interval` 定时轮询（默认 60 秒，0 表示禁用），资源读取返回最近一次轮询结果；还没轮询过或禁用轮询时，读取会即时请求一次。
