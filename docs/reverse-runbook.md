# 蓝湖前端逆向流水线

用于把蓝湖 Web 前端（`design-detail` bundle）里的 d2c 转换器**当作黑盒差分基线**：生成它、与自研实现逐值对拍、蓝湖发版后检测语义漂移。

## 目录约定

| 路径                                      | 入库 | 内容                                     |
| ----------------------------------------- | ---- | ---------------------------------------- |
| `scripts/reverse/`                        | ✅   | 流水线脚本（下载→拆包→定位→提闭包→差分） |
| `scripts/reverse/golden.test.ts`          | ✅   | 门控差分测试（独立配置，CI 不加载）      |
| `scripts/reverse/vitest.golden.config.ts` | ✅   | 该测试专用配置：主测试集不含它           |
| `docs/reverse-runbook.md`                 | ✅   | 本文档                                   |
| `.reverse/bundle/`                        | ❌   | 蓝湖 chunk 原文（编译产物，禁止入库）    |
| `.reverse/webcrack/`                      | ❌   | 拆包结果                                 |
| `.reverse/golden/`                        | ❌   | 黑盒闭包 + `MANIFEST.json`               |
| `scripts/reverse/fixtures.json`           | ✅   | 样本清单（路径/URL，不含内容）           |
| `.reverse/fixtures/`                      | ❌   | FigmaJSON 样本（同步产物）               |
| `.reverse/expected/`                      | ❌   | 黑盒输出的期望值                         |

`.reverse/` 已在 `.gitignore` 中。蓝湖产物**只存在于本地**，绝不提交、不发布——这是版权边界。

## 一次性准备

```bash
bun run reverse:build-golden      # 发现 chunk → 下载 → webcrack 拆包 → 组装 CJS 黑盒
```

产物是 `.reverse/golden/*.cjs`，入口 `loadGoldenConverter()`，等价于蓝湖前端调用
`c(doc, "d2c-figma", { expandD2cSliceChildren: false })`。

## 抓样本

样本清单在 `scripts/reverse/fixtures.json` 入库（只存路径/URL，不存内容）。

**样本策略：只允许使用入库样本**（当前仅 `mocks/figma_json.json`，导出器 1.2.27）。
蓝湖线上直链指向企业生产设计数据且免认证可下载——**禁止**把生产数据的 URL 或内容
写入仓库、fixtures 清单或测试。

```bash
bun run reverse:fetch-fixtures              # 按清单同步样本到 .reverse/fixtures/
# 单个直链抓取仅限本地分析，不得写入 fixtures.json：
bun run reverse:fetch-fixtures --url "https://assets.lanhuapp.com/FigmaJSONxxx.json" --name <画板id>
```

## 生成期望 + 差分

```bash
bun run reverse:generate-expected                       # 黑盒跑全部 fixture
bun run reverse:diff --impl golden                      # 管道自检（应为 PASS）
bun run reverse:diff --impl src/lanhu/design-convert.ts:convertDesignSource
```

被测实现签名必须与蓝湖一致：`convert(doc, "d2c-figma", options) → 内部模型`。
输出做 JSON 往返规范化后 deep-equal（对象键序无关、数组顺序敏感）。

## 门控测试（不进 CI）

```bash
bun run test:golden                                        # 默认实现路径
GOLDEN_IMPL=golden bun run test:golden                     # 黑盒自检
GOLDEN_IMPL=.reverse/impls/x.ts:convertDesignSource bun run test:golden
```

主配置 `vitest.config.ts` 的 include 不含该文件，所以 `bun run test` / CI 完全不会加载它。
未设 `RUN_GOLDEN=1` → 整体 skip；设了但 fixtures/expected/实现缺失 → 直接失败并给出待执行命令。

## 蓝湖发版后

```bash
bun run reverse:build-golden --force    # 重新发现 chunk（hash 自动解析）+ 重新拆包
bun run reverse:generate-expected
bun run reverse:diff --impl golden      # 自检
bun run reverse:diff --impl <自研实现>  # 看语义是否漂移
```

chunk 文件名带内容 hash，但**不需要手改常量**：`discoverChunks()` 从
`index.html` 的 `window._NewJS` 取核心 chunk，从 `manifest.js` 的 chunkId→name/hash
两张表还原懒加载 chunk（`design-detail`）。结果缓存在 `.reverse/chunks.json`，
`--force` 时重取。`MANIFEST.json` 记录当次使用的 chunk 版本，便于年代比对。

## 定时漂移探测（contract-check）

`.github/workflows/contract-check.yml` 的 `converter-drift` job 每日执行一次，与 API 契约检查并列：

```
build-golden --force   → 重新发现/下载 chunk → webcrack 拆包 → 组装黑盒
fetch-fixtures         → 按 fixtures.json 同步样本
generate-expected      → 黑盒生成期望
diff --impl src/lanhu/design-convert.ts:convertDesignSource
```

**失败含义是"蓝湖改了转换语义"**，不是本仓库代码有 bug：要按新黑盒重新移植转换器。
无需 secret；webcrack 版本固定在 `lib.ts` 的 `WEBCRACK_VERSION`。

覆盖边界：只有 `d2c-figma` 链路有样本（1 个入库画板），其余四个 kind 的分支不参与对拍。
样本不含企业生产数据，converter-drift 不会因线上直链失效而变红。

## diff 语义：包含而非全等

`deepDiff`（scripts/reverse/lib.ts）是**包含校验**：黑盒输出的每个字段必须在自研输出中
逐值相等；自研输出允许携带黑盒没有的字段。当前许可的补全：

- `parentID`：父节点 id（源嵌套树直写）。蓝湖 d2c 转换器因 web_id 时机问题未写出
  （留有 never 生效的 `ownParentID` 半成品字段），而 Sketch 上传文档原生携带该字段——
  属于补全内部模型 schema 缺口，不是偏离蓝湖。
- `id`：蓝盒只在组件节点写 id，其余节点补全（parentID 挂载索引依赖它）。

若补全字段被上游正式输出且语义不同，diff 会以"共同字段值不同"的方式暴露。

## 链路覆盖矩阵

| 源格式      | kind                | 转换器分支               | 样本                   | 验证状态                            |
| ----------- | ------------------- | ------------------------ | ---------------------- | ----------------------------------- |
| Figma       | d2c-figma           | 主体                     | 6 个（2 个导出器版本） | ✅ 差分对拍 + 建树一致率 100%       |
| MasterGo    | d2c-master          | 字重分支                 | 无                     | 未验证（照抄源码语义）              |
| Photoshop   | d2c-ps / d2c-ps-uxp | 层序翻转、ddsType        | 无                     | 未验证（照抄源码语义）              |
| Adobe XD    | d2c-xd              | 行高来源分支             | 无                     | 未验证（照抄源码语义）              |
| Sketch 上传 | 无标记（直通）      | 无转换（文档即内部模型） | 无                     | 透传；文档带 parentID，建树路径同上 |

## 层级树（design-tree.ts）

`buildLayerTree(SketchDocument)` 只依赖内部模型自身的 `parentID` 建树，对全格式一致。
验证方式：建树结果的父子对与**源文档嵌套树**（转换器正向规则构造的真实树）逐对比较，
6 个 Figma 样本 1339/1339 全等。语义要点：

- `parentID` 指向**最近存活祖先**：纯分组节点（groupLayer 且无切图）被转换器提升时
  不占位，其子层的 parentID 直接指向提升宿主——即 HTML 渲染所需的视觉父；
- 与蓝湖 Icfe 的两处刻意差异：父缺失时挂画板（蓝湖丢弃节点）、画板判定放宽为
  "parentID 缺失或 null"（转换器总是写出该字段）。

## 已知约束

- **转换器定位特征**：含 `"d2c-figma"` 且含 `"sketchPlugin"` 的模块。若蓝湖重构导致特征消失，
  `locateConverterModule()` 会抛错（不会静默取错模块）。
- **依赖闭包**：webpack 跨 chunk 共享模块。webcrack 标 `missing` 的依赖从原始 chunk 提取，
  按模块定义文本 + mini webpack runtime 包装。模块形参名必须保留（`NLly` 用 `(e,t,n)`、
  vendors helper 用 `(t,e)`），包装时按提取到的形参传参。
- **黑盒产物是 CJS**：项目 `"type": "module"`，故用 `.cjs` + `createRequire`，bun / node / vitest 通吃。
- **只覆盖转换器语义**：黑盒输出是蓝湖内部模型（`sketchPlugin` 格式），与源格式 JSON 是两个 schema。
