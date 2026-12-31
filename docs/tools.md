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

所有坐标都是画板坐标系，单位 px。

- 底图默认 1x：像素和设计坐标 1:1，LLM 目测的像素坐标可以直接当设计坐标用。
- 切图和节点截图默认 2x：源切图通常是 2x / 3x，2x 是画质和体积的平衡；`scale` 可以显式改倍率，源不是目标倍率时重采样。SVG 是矢量，原样返回。

## 输出约定

- 图片默认作为 MCP image 内容返回，Agent 直接看。
- `output: "path"` 以文件形式返回：stdio 模式写入系统临时目录 `swan-lake/file/` 并返回绝对路径；HTTP 模式写入 `swan-lake/http-file/` 并返回下载 URL（未配置 `--public-url` 时为 `<server-url>/files/<name>` 占位符）。
- `getProductDocumentPage` 的 `preview` 返回 Axure 页面 mapping 地址：stdio 是本地路径，HTTP 模式是托管在 `swan-lake/axure-file/` 的下载 URL（未配置 `--public-url` 时为 `<server-url>/axure/<name>.json`），用于 `axure-server <mapping>` 启动本地预览。
- `output: "resource"` 返回 MCP 资源内容块（blob），依赖客户端支持；文本工具对应 `textOutput: "inline" | "file" | "resource"`。
- 批量导出时单个图层失败不影响其它图层，失败项以文本列出。
- 响应超长被客户端拒绝时，`text_offset` 可以跳过开头 N 个字符重试；JSON 结构会被破坏，所以只作为兜底。
- 所有工具都接受通用入参 `no_cache`：传 `no_cache: true` 时本次调用跳过响应缓存读取，直接请求上游并用新响应刷新缓存；不传时正常命中缓存（GET 与读型 POST 默认缓存 10 分钟）。

## 运行模式

默认 stdio。`--http` 开启 HTTP 模式，同一个进程提供三个路由：

- `/mcp`：MCP Streamable HTTP，由 `@modelcontextprotocol/server` 的 `createMcpHandler` 处理，每个请求创建一个无状态的 server 实例。
- `/files/*`：用 `@hono/node-server` 的 `serveStatic` 托管 `swan-lake/http-file/`。Content-Type、Content-Length、HEAD、Range 和目录穿越防护都由它处理；响应统一附加 `Content-Security-Policy: script-src 'none'`，导出文件与 `/mcp` 同源，页面里的脚本不能执行。
- `/axure/*`：用同样的方式托管 `swan-lake/axure-file/`（Axure 页面资源与 mapping JSON），响应同样附加 CSP。`getProductDocumentPage` 的 `preview` 在 HTTP 模式下返回该目录下的 mapping URL，客户端用 `axure-server <url>` 在本地起预览服务：CLI 只代理这份 mapping 引用的 md5 资源，不转发任意路径，浏览器也只在本地 CLI 端口上执行页面脚本。

参数与行为：

- `--host` 默认 `127.0.0.1`，`--port` 默认 3000；`--host 0.0.0.0` 是正常的远程部署方式。
- `--public-url`：文件 URL 的基准地址，可带端口或路径前缀；不传时用 `<server-url>` 占位符，由客户端替换。不从请求头或监听地址推导。
- `SWAN_LAKE_TOKEN` 环境变量：设置后 `/mcp` 与静态托管（`/files/*`、`/axure/*`）都需要 `Authorization: Bearer <token>`；远程 `axure-server <url>` 用同名环境变量提供 token。不设置则依赖网络边界或反向代理。
- `--no-cookie`：启动时不要求 `LANHU_COOKIE`，每次请求从 `X-Lanhu-Cookie` 请求头读取 Cookie（优先于环境变量）；都没有时返回面向客户端的错误，提示在请求头里补充。普通 HTTP 模式使用服务端 `LANHU_COOKIE`。
- 文件不过期、不内置清理：随机文件名就是地址，文件存在就能访问，清理交给使用方。

截图对比的 `screenshot_url` 只接受 http/https 的图片地址，服务端下载到内存后立即对比，不落盘不缓存；`screenshot_path` 是服务端路径，HTTP 模式下会报错提示改用 `screenshot_url` 或 `screenshot_base64`。

`screenshot_url` 的主机受白名单限制：默认不允许访问任何主机，用 `--screenshot-allow <域名/IP,...>` 指定可访问的域名/IP（本机也要写出来，如 `localhost,127.0.0.1,::1`），`*` 表示全部放行（不推荐）。白名单按 URL 的主机名精确匹配；跟随重定向时每一跳都会重新校验，域名解析到哪个 IP 不参与判断。

## 产品资料

### 总看板

`getProjectBoardMap` 把总看板上的画板、文字卡片与链接卡片按位置组织成「区域 → 邻近组 → 行」，并附带画板间连线和评论，回答「产品由哪些页面组成、流程怎么推进、页面之间有什么关联」。

有些项目会直接用文字卡片和连线在总看板上描述流程，这时它能替代或补充产品文档。没有文档时以总看板为主，有文档时再用文档补足规则和原型细节。

输出是 Markdown 而不是 JSON，因为它主要是给 LLM 和人直接阅读的结构化文本，筛选后也不会重新编号，`G1` 在全量和筛选结果里是同一个组。

聚类依赖设计师按视觉关系摆放画板，摆放随意时自动分组不一定准确。

### 产品文档

项目里的 PRD / 原型分两类：

- **Axure**：可以读页面目录、页面 HTML（样式内联，不需要浏览器）、整页截图，或拿 `preview` 返回的 mapping 地址用 `axure-server <mapping>` 在本地起可交互的预览服务。Agent 一般先看目录，再按页读截图或 HTML。
- **PDF / Word / PPT / Excel**：只下载源文件（stdio 返回本地路径，HTTP 返回下载 URL），内容解析交给本地工具。

页面截图需要 Chromium。Swan Lake 不自动探测系统浏览器，只使用 Playwright 管理的 Chromium 或用户显式指定的浏览器：自动探测带来的版本和行为不确定性，比省下的一次配置更麻烦。浏览器不可用时，`output: "html"` 是无浏览器路径。

## 设计图转代码

`generateDesignCode` 直接读取蓝湖为画板生成的转代码元数据，转换成 HTML 与样式。它不从虚拟 DOM 反推布局，虚拟 DOM 与转代码是两条独立路径：前者用于理解设计，后者用于直接产出代码。因此只有已在蓝湖开启设计图转代码的画板可以使用该工具。

画板是否支持转代码可以提前识别：`listProjectImages` 和 `getProjectBoardMap` 会请求 `dds_status=1`，对已开启该功能的画板输出 `codegen: true`；`getDesignVdom` 遇到支持转代码的画板也会在结果末尾追加提示。Agent 不需要先试错调用 `generateDesignCode`。

转换结果分成结构层和样式层：结构层决定标签层级，样式层保存归一化后的 CSS 声明；`format` 决定如何组合两者。`tailwind` 使用精确值转换，颜色不做近似匹配，必要时回退到任意值或任意属性，仍无法无损表达时直接报错。

## 设计走查

`compareDesignImage` 用 pixelmatch 比较设计图和实现截图，返回差异比例、差异包围盒、3×3 分布、Top 差异区域及候选 `lid`，并附差异图。Agent 拿到 `lid` 后回到 `getDesignVdom` / `runDesignRuntime` 看该图层的样式，形成走查闭环。

对比前只按宽度对齐：两张图缩放到同一宽度，顶部对齐后取较小的缩放高度参与对比，不做拉伸。宽高比不一致时拉伸几乎一定是错的，因此没有强制拉伸的选项；宽度不一致只会得到一条提醒，高度多出的部分直接不计入对比。

默认忽略抗锯齿，文本渲染差异可能误报，用 `ignore_regions` 排除动态内容。
