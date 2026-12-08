# 产品文档功能实施计划

> 目标：在 swan-lake 中提供蓝湖产品文档的读取能力——非 Axure 文档给直链，Axure 文档给页面目录、文字、标注与截图。
> 参考实现：`.cache/lanhu-mcp`（Python）。本计划不含任何代码改动，仅描述方案与顺序。

## 1. 范围

**做**

- 文档列表（含 `type`）、文档元数据 / 版本
- 非 Axure 文档（pdf / word / ppt / excel / 未知类型）返回文件直链，不启浏览器
- Axure 文档：页面目录（sitemap）、页面 HTML（无浏览器）；截图可选

**不做（本期）**

- 编辑、上传、评论、导出 PDF
- 自动发现/自动使用系统浏览器
- 通用网页抓取能力

## 2. 现状

| 项                                         | 状态                                                           |
| ------------------------------------------ | -------------------------------------------------------------- |
| `listProductDocuments` SDK                 | ✅ 已生成（`src/api/sdk.gen.ts`）                              |
| `getDesignImageInfo`（可复用于文档元数据） | ✅ 已生成                                                      |
| `EnvelopeOfProductDocuments` 契约          | ❌ 错写成 `data`，真实为 **`result`**                          |
| OpenAPI 中该端点描述                       | ❌ 写着「先取 data，回退 result」                              |
| Axure bundle 下载 / HTML 修正              | ❌ 无                                                          |
| 浏览器渲染层                               | ❌ 无（Playwright 仅 devDependency，供 design-compare 脚本用） |
| 产品文档相关工具                           | ❌ 无                                                          |

## 3. 关键设计决策

### 3.1 契约固定，不做回退

`/api/project/product_documents` 的成功 payload **固定是 `result`**。端点适配器里不写 `data ?? result`；`data ?? result` 只允许存在于通用 envelope 守卫层（`isBusinessSuccess`），且该层只判断 `code`。

同类端点一律「一个接口一个固定形状」；契约变化必须显式改动 OpenAPI + 生成类型 + 适配器，不允许运行期兜底掩盖。

### 3.2 浏览器：默认只用受管 Chromium

| 来源              | 触发条件                                             | 行为                                                                    |
| ----------------- | ---------------------------------------------------- | ----------------------------------------------------------------------- |
| `managed`（默认） | 未配置任何变量                                       | 只用 `chromium.executablePath()` 指向的 Playwright Chromium，缺失即报错 |
| `executable`      | `SWAN_LAKE_BROWSER_EXECUTABLE`                       | 使用指定二进制                                                          |
| `cdp`             | `SWAN_LAKE_BROWSER_CDP`                              | `connectOverCDP` 连接用户主动开启的浏览器                               |
| `channel`         | `SWAN_LAKE_BROWSER_CHANNEL=chrome\|msedge\|chromium` | 使用系统安装的浏览器（必须显式声明）                                    |

规则：

- 不扫描 PATH、不读注册表、不试系统默认浏览器
- 多个来源同时配置 → 直接抛「配置冲突」，不做优先级猜测
- 每次启动输出一行可审计来源：`浏览器来源：managed（chromium-1255）`

### 3.3 无端口静态服务：按文档子域隔离

用 `context.route('http://*.axure.local/**')` 把本地存储映射为 URL，不监听端口。**docId 放在子域里**，因为不同文档可能存在相同 `src` 路径：

```
http://d-2ee2f726.axure.local/发现-推荐.html
http://d-2ee2f726.axure.local/files/发现-推荐/data.js
```

- 从 host 取 docId → 查该文档的 `src → sign_md5` 索引 → `swan-lake/axure-file/<sign_md5>`
- 只查表不拼路径；索引里没有就 `abort()`，不回落、不猜测
- 相对引用天然留在同一子域，HTML 不需要改
- 非 `*.axure.local` 请求一律 `abort()`（阻断 alistatic 等外链、避免挂起）
- 每次渲染一个 `browser.newContext({ serviceWorkers: 'block' })`，context 之间不共享 cookie / storage / cache
- 该方案在 `launch()` 与 `connectOverCDP()` 下行为一致

隔离的三层边界：

| 维度            | 谁保证                                         |
| --------------- | ---------------------------------------------- |
| 请求路径 → 文件 | docId 索引（`Map<docId, Map<src, sign_md5>>`） |
| 运行时状态      | Playwright context                             |
| 磁盘文件        | 不隔离：md5 是内容，跨文档共享同一份           |

索引按页懒加载：渲染某页时把该页 mapping 合并进所属文档的索引；同一文档内同 `src` 出现不同 `sign_md5` 视为数据异常，直接报错。

选子域而不是「每个 context 闭包绑定一个文档」，是为了避免以后做页面池、或同时预览两个文档时串档——路由是纯函数 `(docId, path) → 文件`，context 怎么复用都不会错。

不采用：`file://`（origin 为 `null`）、`page.setContent`（多资源不成立）、`sirv`/`serve-handler`（占端口，仅 debug 可选）。

### 3.4 依赖与分发

- 依赖 `playwright-core`（无 postinstall、不含内核，约 14MB），不用 `playwright`
- `bun build` 增加 `--external playwright-core`，与现有 `--external sharp` 保持一致
- 浏览器按需安装到 Playwright 全局 registry（Linux `~/.cache/ms-playwright`），由包的版本锁定 revision；安装直接复用 `npx playwright-core install chromium`，不自建 CLI
- **禁止**在 postinstall 中下载浏览器

### 3.5 缓存：`swan-lake/axure-file/<pathname>`

| 缓存       | 位置                                          | Key        |
| ---------- | --------------------------------------------- | ---------- |
| API 响应   | 现有内存缓存（10 min / 1MB）                  | 现有规则   |
| Axure 资源 | `os.tmpdir()/swan-lake/axure-file/<pathname>` | `sign_md5` |
| 截图       | 不落盘                                        | —          |

`swan-lake` 是既有的临时目录命名空间（`src/utils/assetOutput.ts` 的 `TEMP_NAMESPACE`），下面还会放别的缓存，所以按来源再分一层 `axure-file`：

| 访问 URL                                         | 磁盘路径                                       |
| ------------------------------------------------ | ---------------------------------------------- |
| `https://axure-file.lanhuapp.com/8d07b4ac….html` | `<tmpdir>/swan-lake/axure-file/8d07b4ac….html` |
| `https://axure-file.lanhuapp.com/ef6db10a….css`  | `<tmpdir>/swan-lake/axure-file/ef6db10a….css`  |

- baseUrl 固定 `https://axure-file.lanhuapp.com/`，所以目录名直接叫 `axure-file`，文件名就是 pathname
- `versions[0].json_url` 指向 OSS，但同一 key 在 axure-file 上返回同一份内容（实测两者均 200、4187 字节一致），统一走固定 CDN，缓存里不保留 host
- 蓝湖用 md5 命名，同一资源在任何文档里都是同一路径，跨项目自动复用
- 页面里的相对路径（`files/发现-推荐/data.js`）通过 page mapping 的 `src → sign_md5` 还原，不拼相对路径
- 目录用 `node:os` 的 `tmpdir()`，清理交给系统策略；不做 LRU / TTL，也不提供清理命令
- 下载先写 `.part` 再 rename，避免半截文件被复用
- 内容不进日志、不上传

### 3.6 按 `type` 分流

`/api/project/image` 的 `result.type` 已观察到 `axure | pdf | word | ppt | excel`。只有 Axure 需要浏览器：

| type                             | 处理                                     | 浏览器     |
| -------------------------------- | ---------------------------------------- | ---------- |
| `axure`                          | 下载 bundle → 静态提取文字；截图才渲染   | 仅截图需要 |
| `pdf` / `word` / `ppt` / `excel` | 下载源文件到本地，返回绝对路径           | 不需要     |
| 未知                             | `issueReason("未适配的文档类型 <type>")` | 不需要     |

**下载由我们负责**，不把链接丢给模型自己抓——否则文件会落到不可控的位置。

实测（2026-12，4 个非 Axure 文档）：

- 源文件地址在 `versions[0].url`（`json_url` 为 undefined）；`md5` 恒为 `null`
- 末段是 UUID，不是内容哈希；同一版本每次查询返回同一个 URL，无签名、不过期
- `content-type` 恒为 `application/octet-stream`，链接里也没有扩展名
- 两个域名 `axure-file.lanhuapp.com` 与 `lanhu-axure-file.oss-cn-beijing.aliyuncs.com` 是同一份内容的镜像：实测 3 个 slug 的 `content-length` 与 `ETag` 完全一致

因此：

- **统一从 `https://axure-file.lanhuapp.com/<slug>` 下载**，忽略 API 返回的 OSS 主机
- 落盘名 = `<slug>.<ext>`，扩展名由 `type` 决定（`pdf → .pdf`、`word → .docx`、`ppt → .pptx`、`excel → .xlsx`）
- 位置与 Axure 资源同一层：`<tmpdir>/swan-lake/axure-file/<slug>.<ext>`
- 去重就是「文件已存在且非空则跳过」——slug 与内容一一对应，不需要额外记账；版本更新会换 slug，自然产生新文件
- 需要 `docId / version` 归组时只放在返回值里，不参与磁盘布局

未知 `type` 不做兜底：那会把不支持的格式伪装成成功。按仓库既有约定走 `issueReason`（`src/lanhu/issue.ts`）。

注：该函数现在固定写「画板信息」，用在文档场景时需要把措辞泛化为「文档 / 画板信息」。

### 3.7 文字提取不需要浏览器（实测）

页面文本就在 HTML 里，只是以数字实体编码（`&#x63A8;&#x8350;` = 推荐），`linkedom` 解析即可还原。用 3 个真实页面实测：

| 页面      | 静态提取   | 浏览器可见文本 | 静态未命中                                  |
| --------- | ---------- | -------------- | ------------------------------------------- |
| 个人页面  | 75         | 75             | 0                                           |
| 朋友-动态 | 28         | 44             | 3（均为浏览器隐藏的控件）                   |
| 发现-推荐 | 27（去重） | 33（去重）     | 差异主要是分块粒度（一个容器 vs 多个 span） |

结论：**文字（含标注类长文本）可以零浏览器拿到**，且噪声方向是「多」，不是「少」。

浏览器只在两件事上不可替代：截图、动态面板的可见性过滤（多 state 同时存在于 DOM）。坐标不需要浏览器——CSS 里已有 `#uN{left/top/width/height}`，group 的偏移可从 `data-left/top` 补。

补充：`page.annotations` 在演示文档 11 个页面里全为 0，Axure 标注并不普遍，**标注能力降到 P3**。

页面 `data.js` 里还有一份结构化模型：`objects[]` 带 `friendlyType` / `style.location` / `style.size` / `visible`，比 CSS 更可靠地补 group 偏移与隐藏控件，可作为 HTML 内联时的几何与可见性来源。

外链：演示文档 11 个页面里 `href`/`src` 无绝对 URL、无 iframe、无 hyperlink/交互字段，因此没有「Axure 链接到蓝湖设计图」的样本。若存在，最可能落在 `data.js` 的交互字段或 `<a href>`，解析 HTML 时保留绝对链接、不重写即可。

### 3.8 页面里的两段蓝湖内联脚本（实测）

每个页面 HTML 的 `<head>` 都有两段内联脚本，运行时动态注入外部资源：

| 注入的资源                                            | 实际内容                                                                                                                                         |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `//alistatic.lanhuapp.com/axureStyle.css?t=<random>`  | 蓝湖查看器样式：隐藏滚动条、热区脉冲动画、标注高亮                                                                                               |
| `//alistatic.lanhuapp.com/axureMapping.js?t=<random>` | iframe ↔ 查看器的 postMessage 协议：`Load_Ready`、`Axure_DoMapping`、`Axure_NoteSelect`、`Axure_GetDom`、`Axure_CompareDom`、`Axure_ScrollTo` 等 |

处理方式：

- **静态路径**：不执行任何脚本，`<script>` 可以直接全剥
- **截图路径**：需要注入 `lanhu_Axure_Mapping_Data` 桩函数——`data.js` 调用了它，但 bundle 里没有任何脚本定义它（由查看器注入），不补就会抛 `is not defined`；同时 abort 所有 `alistatic` 请求
- 顺带确认：「原型 ↔ 设计图对照」是**查看器能力**（`Axure_CompareDom`、`Current_Source` / `Child_Source`），不存在于 bundle 内

### 3.9 输出 HTML，不做 JSON 化（与 vdom 同构）

现有链路是「蓝湖 JSON → LLM 友好的虚拟 DOM HTML」（`src/lanhu/render`）。产品文档必须同向：**页面 HTML + CSS → 内联样式 HTML**，而不是再翻译成 `{id, type, box, text}` 的 JSON。

理由：

- 反着走会多一层无收益的中间表示，且与 `getDesignVdom` 的输出形状不一致
- 实测 Axure 的 CSS 词汇很窄（`position/left/top/width/height/font-*/color/text-align/border-*`），逐 id 内联成本低，产出就是浏览器里的静态样子
- HTML 对 LLM 友好：结构、层级、文案、样式一次给全，还能直接配 `runDesignRuntime` 式的 JS 查询

原型图不追求像素级还原：

- 产品文档放的是原型，不是设计稿；像素对比、局部取证都不是必要功能
- 截图降级为可选：默认整页一张；只有超过 6000px 的异常长页才分块兜底
- 因此不需要自研布局引擎：内联样式 HTML 已能表达结构与层次，字体度量交给浏览器（只在截图时用）

实测两页的控件构成（说明视觉信息确实多，但不影响「HTML 足够表达结构」这个结论）：

| 页面      | div | 文字控件 | 图片 | 纯视觉控件 |
| --------- | --- | -------- | ---- | ---------- |
| 发现-推荐 | 167 | 34       | 21   | 98         |
| 个人页面  | 372 | 75       | 57   | 221        |

## 4. 目标结构

```
src/api/                          # 修正契约 + 重新生成
src/lanhu/document/
  meta.ts                         # 文档列表 / 元数据 / 版本
  sitemap.ts                      # 工程 JSON → 页面树（rootNodes → flatten）
  bundle.ts                       # 固定 CDN + src→sign_md5 索引 + pathname 落盘
  file.ts                         # 非 Axure 文件直链
  axure/
    styles.ts                     # #uN 规则 → 内联样式
    vdom.ts                       # 页面 HTML → LLM 友好的内联样式 HTML
  browser/
    source.ts                     # BrowserSource 解析 + 冲突检测
    launch.ts                     # 单例启动 / 复用 / dispose
    route.ts                      # d-<docId>.axure.local 静态映射 + 文档索引
    errors.ts                     # BrowserMissingError / BrowserConfigError
  render/
    renderer.ts                   # 可选：整页截图
    screenshot.ts                 # 整页截图；超 6000px 才分块
src/tools/
  listProductDocumentsTool.ts
  getProductDocumentPagesTool.ts
  getProductDocumentFileTool.ts
  getProductDocumentVdomTool.ts
  screenshotProductDocumentTool.ts
```

## 5. 接口契约

```ts
export interface RenderRequest {
  docId: string; // 决定子域：http://d-<docId>.axure.local/
  storeDir: string; // <tmpdir>/swan-lake/axure-file
  entry: string; // 页面在 mapping 里的原始路径，如 "发现-推荐.html"
  index: Map<string, string>; // 该文档的 src → sign_md5
  viewport?: { width: number; height: number }; // 仅截图时使用
  screenshot?: boolean;
  signal?: AbortSignal;
}

export interface DocumentPage {
  html: string; // 内联样式的 LLM 友好 HTML
  shots?: Shot[]; // 仅截图时存在
  diagnostics: string[]; // 非致命问题，走 ToolResult.notice
}

export interface DocumentRenderer {
  readonly capabilities: { html: boolean; screenshot: boolean };
  render(req: RenderRequest): Promise<DocumentPage>;
  dispose(): Promise<void>;
}
```

静态路径（无浏览器）返回同一形状，只是 `shots` 为空。

错误分层：`BrowserConfigError`（配置冲突）、`BrowserMissingError`（内核缺失，带安装指引）、`RenderError`（页面级失败，可降级为部分结果）。

## 6. 里程碑

### M0 契约修正（阻塞后续）

- `lanhu-api-reverse.openapi.json`：`EnvelopeOfProductDocuments` 的 `data` → `result`；删除「回退 result」描述
- `bun run gen:api`，确认 `types.gen.ts` / `sdk.gen.ts` 同步

验收：`bun run typecheck` 通过；`EnvelopeOfProductDocuments` 中不存在 `data` 字段。

### M1 纯数据工具（零浏览器）

| 工具                      | 行为                                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------- |
| `listProductDocuments`    | `team_id + project_id` → `result.resources[]`，输出 id/name/版本/时间（RFC 2822 → Asia/Shanghai）     |
| `getProductDocumentPages` | 取 `versions[0].json_url` → `sitemap.rootNodes` → 扁平化页面树，含 `filename / id / title / 层级路径` |
| `getProductDocumentFile`  | 任意 `type` 返回源文件直链；不内联、不解析、不启浏览器                                                |

验收：三个工具在不装浏览器时可用；非 Axure 文档返回的 `url` 可直接下载到源文件；未知 `type` 走 `issueReason` 报错而非返回链接。

错误处理不写定制文案：`unwrap` 已把业务失败统一转成 `ToolError` 并抛出接口自带的 `msg`，直接透传即可（含英文原文）。

### M2 浏览器基建（可选能力的入口）

- `browser/source.ts` + `launch.ts` + `route.ts`
- 缺内核时的错误文案（安装 / 指定内核 / 显式 channel / CDP 四条路）

验收：未安装内核时列表 / 目录 / 文件 / 文字四个工具不受影响，仅截图给出明确提示；配置冲突有独立错误码；缺内核的错误信息里给出 `npx playwright-core install chromium` 与三种显式来源。

### M3 Axure 页面 HTML（仅 `type=axure`，不启浏览器）

- `bundle.ts`：按 `html.sign_md5` / `mapping_md5` / 资源 `sign_md5` 从 `https://axure-file.lanhuapp.com/<md5>` 下载
- `axure/styles.ts`：解析 `files/<page>/styles.css` 的 `#uN` 规则
- `axure/vdom.ts`：`linkedom` 解析页面 HTML，还原 `&#x...` 实体，把样式内联，剥掉 Axure 脚本与空 div
- `getProductDocumentVdom` 工具：返回内联样式 HTML，零浏览器依赖

验收：三个真实页面的文案覆盖率 ≥ 95%（参照 3.7 基线）；输出是可直接阅读的 HTML；不装浏览器可用。

### M4 可选截图

- 整页一张：`page.screenshot({ fullPage: true })`，由 CDP `captureBeyondViewport` 一次截完，不需要滚动
- 尺寸取内容实际外框（实测 800×600 视口下，1199×828 的内容被完整截成 1199×828）
- 不做裁剪、不做局部取证
- 截图时加 `animations: 'disabled'`，避免动画导致的重影

分块兜底（仅在超长页触发）：

- 阈值 6000px——比 Chromium 单图上限 16384px 更保守，因为再大单张图对客户端已经偏重
- 分块参数 960px 高、96px 重叠（沿用 lanhu-mcp）
- 必须写 `{ fullPage: true, clip }`：**clip 单独用会被裁剪到视口内**，配 fullPage 才截得到视口之外（已实测）
- 触发时在 notice 里说明「页面超长，已分块 N 张」

实测演示文档 11 个页面：内容高度 760–972px，宽度 432–1199px，全部远低于阈值。超长页（长图式原型、把多屏拼在一页）存在但罕见。

验收：长页能一次截全；未安装内核时只影响截图，其余工具不受影响。

### M5 打磨

- 标注（P3）：`page.annotations` 在真实样本中普遍为空，最后再做
- bundle 下载并发限流
- `docs/tools.md` 增补产品文档工具与浏览器前置条件

## 7. 移植映射（lanhu-mcp → swan-lake）

| 能力               | 参考位置                     |
| ------------------ | ---------------------------- |
| 文档列表           | `lanhu_mcp_server.py:3398`   |
| 文档元数据         | `:3253`                      |
| 页面目录           | `:3540`、`:3572`             |
| Axure 下载         | `:3686`                      |
| HTML 修正          | `:4606`                      |
| 文本 / 标注 / 截图 | `:5119`                      |
| 局部取证           | `:6876`                      |
| 非 Axure 文档      | lanhu-mcp 未实现，本仓库新增 |
| 工具注册           | `:5872`、`:5901`、`:6527`    |

对应测试：`tests/test_product_documents.py`、`test_axure_rendering.py`、`test_axure_annotations.py`、`test_axure_focus.py`（转成 fixture + Vitest）。

与 lanhu-mcp 的行为差异（有意为之）：

- lanhu-mcp 输出文本块，`TreeWalker` 只取文本节点，`<a href>` 会被丢弃；标注也只取 `fn/label/noteText/scriptId/position`，没有链接字段
- 本项目输出 HTML，链接天然保留，这是「输出 HTML」而不是文本块的实际收益之一

## 8. 测试策略

| 层                 | 方式                                                                       |
| ------------------ | -------------------------------------------------------------------------- |
| sitemap / 标注解析 | 真实脱敏工程 JSON fixture                                                  |
| 渲染               | `FixtureRenderer`：录制好的 `RenderResult`，CI 不需要内核                  |
| 浏览器             | 独立 `bun run test:browser`，需显式 `SWAN_LAKE_BROWSER_TEST=1`；沙箱内跳过 |
| 发布产物           | `bun run check:dist`，确认 dist 不含 playwright-core 且能在 Node 20 启动   |

## 9. 风险

| 风险                       | 对策                                                                 |
| -------------------------- | -------------------------------------------------------------------- |
| Axure 版本差异导致解析失败 | 解析器对缺字段容错；diagnostics 输出而非抛错；fixture 覆盖 ≥2 个版本 |
| CI / 沙箱无法启动 Chromium | 默认测试不依赖浏览器                                                 |
| 长页截图内存峰值           | 分块 + 逐块释放；单次返回张数上限                                    |
| 临时目录残留 / 隐私        | 交给系统 tmp 清理；单目录按版本隔离；内容不入日志                    |
| 包体积回退                 | `--external playwright-core`；CI 校验 dist 体积与产物内容            |
| 用户误以为自带浏览器       | 默认 `managed`；错误文案明确「不会自动使用系统浏览器」               |

## 10. 交付检查

- [ ] `bun run check` / `typecheck` / `test` / `check:dist` 全绿
- [ ] `docs/tools.md` 与新工具描述一致，含浏览器安装说明
- [ ] README 与 `docs/tools.md` 说明浏览器可选、安装命令与显式来源
- [ ] 依赖变更写入 CHANGELOG（新增 `playwright-core`，无浏览器下载）
