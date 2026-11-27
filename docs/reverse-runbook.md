# 蓝湖前端逆向流水线

用于把蓝湖 Web 前端里的 d2c 转换器**当作黑盒差分基线**：生成它、与自研实现逐值对拍、蓝湖发版后检测语义漂移。

技术路线：从蓝湖前端 chunk 用 **Wakaru**（`@wakaru/cli`，版本固定于 `lib.ts` 的 `WAKARU_VERSION`）解包出可读模块，经 **bun runtime plugin 兼容层**直接加载原始产物——产物零改写落盘，兼容在加载期注入。

## 目录约定

| 路径                            | 入库 | 内容                                          |
| ------------------------------- | ---- | --------------------------------------------- |
| `scripts/reverse/`              | ✅   | 流水线脚本（下载→解包→定位→兼容加载→差分）    |
| `docs/reverse-runbook.md`       | ✅   | 本文档                                        |
| `.reverse/bundle/`              | ❌   | 蓝湖 chunk 原文（编译产物，禁止入库）         |
| `.reverse/wakaru/d2c/`          | ❌   | d2c 链路解包产物（design-detail+vendors+common） |
| `.reverse/wakaru/inspect/`      | ❌   | inspect 标注模块解包产物（人工分析用）        |
| `scripts/reverse/fixtures.json` | ✅   | 样本清单（仓库路径，不含内容）                |
| `.reverse/chunks.json`          | ❌   | chunk 文件名发现缓存                          |

`.reverse/` 已在 `.gitignore` 中。蓝湖产物**只存在于本地**，绝不提交、不发布——这是版权边界。

## 逆向目标

两个可参数化的目标（`--target`）：

- **d2c**：转换器模块（Figma/MasterGo 等源 JSON → 内部模型）。解包
  design-detail/vendors/common 三件 chunk，转换器主体按双特征定位
  （`"d2c-figma"` + `"sketchPlugin"` 唯一命中，当前 `module-LWKQ.js`）；
- **inspect**：标注模块（内部模型 → 标注页的位置/大小/代码面板）。只解包
  `inspect.*` chunk，产物供人工分析，未提取纯函数。

```bash
bun run reverse:prepare --target inspect   # 逆向 inspect
bun run reverse:prepare --target d2c       # 显式构建 d2c
```

日常 diff 无需显式准备：`reverse:diff` 自动检测产物，缺失时按 d2c 路径构建。

## 样本

样本清单在 `scripts/reverse/fixtures.json` 入库（只存仓库路径，不存内容）。
`reverse:diff` 运行时按清单直接读取仓库样本（`mocks/` 下）。

**样本策略：只允许使用入库样本**（`mocks/` 下清单所列样本，导出器版本见各样本
`meta.plugin.version`）。蓝湖线上直链指向企业生产设计数据且免认证可下载——**禁止**
把生产数据的 URL 或内容写入仓库、fixtures 清单或测试。

## 差分验证

```bash
bun run reverse:diff
```

一条命令完成：自动就绪黑盒 → 黑盒对全部 fixture 现跑基准 → 与自研转换器逐值对拍。
基准不落盘（黑盒是纯函数，现跑现拍）；被测实现签名必须与蓝湖一致：
`convert(doc, "d2c-figma", options) → 内部模型`。输出做 JSON 往返规范化后
deep-equal（对象键序无关、数组顺序敏感）。

## 蓝湖发版后

```bash
bun run reverse:prepare --target d2c --force   # 重新发现 chunk（hash 自动解析）+ 重新解包
bun run reverse:diff                           # 看语义是否漂移
```

chunk 文件名带内容 hash，但**不需要手改常量**：`discoverChunks()` 从
`index.html` 的 `window._NewJS` 取核心 chunk，从 `manifest.js` 的 chunkId→name/hash
两张表还原懒加载 chunk。结果缓存在 `.reverse/chunks.json`。

## 定时漂移探测（contract-check）

`.github/workflows/contract-check.yml` 的 `converter-drift` job 每日执行一次：

```
diff → 黑盒缺失则自动构建（发现/下载 chunk → Wakaru 解包 → 定位）→ 与自研转换器逐值对拍
```

**失败含义是"蓝湖改了转换语义"**，不是本仓库代码有 bug：要按新黑盒重新移植转换器。
无需 secret；Wakaru 版本固定在 `lib.ts` 的 `WAKARU_VERSION`。

## 当前语义漂移（2026-11-27 检出，待移植）

蓝湖发版（design-detail hash `23049144` → `c6cca9ef`）后转换器出现两处新行为，
新黑盒输出与自研实现对拍 FAIL：

- **Figma 链路**：新增 auto-layout 输出字段 `itemSpacing` / `paddingLeft` /
  `paddingTop` / `paddingRight` / `paddingBottom`（自研未写出这些字段）；
- **MasterGo 链路**：根画板引入固定 id `master-root-artboard`，并以它重写
  `id` / `parentID` 挂载（自研仍用源画板 uuid）。

移植完成前，`reverse:diff` 与 converter-drift 会持续 FAIL——这是漂移检测的设计行为。

## 产物形态与兼容层（bun 实测规则）

Wakaru 解包产物按**模块导出证据**分流为两种形态，bun 的加载判定只看
**有无 `import`/`export` 声明**（与 `module.exports`/`require` 调用无关，
`package.json type` 字段也不参与）：

| 模块形态 | 数量 | 来源 | 加载方式 |
| --- | --- | --- | --- |
| ESM（harmony 痕迹：`__webpack_require__.d` / `__esModule`） | ~834 | TS/ESM 源码的模块（含转换器主体） | bun 原样加载；文件内 `require` 调用 bun 自动注入 |
| CJS（纯 `module.exports` 赋值） | ~320 | 老 npm 包 / webpack loaders / babel-esbuild runtime helper | bun 内容启发式自动按 CJS（即使 type:module），零处理 |
| 混合（CJS body + ESM 语句） | 7 | CJS 模块引用了被 ESM 化的目标 / babel helper 的 default 导出 | plugin 注入 `module`/`exports` 变量修好 |

兼容层注入规则（`registerWakaruCompat` → `planCompat`）：

- 判定用 **`oxc-parser`**（与 bun 同源的 Rust 解析器，`lang: 'jsx'`——Wakaru 会把
  `hostCreateElement` 之类反编译成 JSX 代码），正则只做关键词预筛。原因：正则分不清
  字符串字面量/注释里的假命中——多行模板串里的行首 `export default` 会导致漏追加
  默认导出（引用方链接失败），字符串里的 `require("id")` 会被误改写（污染产物）；
- ESM 证据只认 `staticImports`/`staticExports` 非空（`import.meta` 不算——bun 实测
  仍按 CJS 加载，故纯 `import.meta` 文件零处理）；
- 真引用 `module`/`exports` 标识符 → 前置注入
  `var module = { exports: {} }; var exports = module.exports;`；
- 无 `export default` 的追加 live-binding 默认导出
  （`let __cjs_default__; export { __cjs_default__ as default };` 末尾赋值——
  直接追加 `export default <表达式>` 是值快照，会拿到自解包 helper 的空对象）；
- 已有 `export default` 的不追加；
- 裸 id `require("mid")` 按 AST 定位的字符串字面量范围精确改写为产物内相对路径
  （合并拆包后转换器闭包内已趋近于零，纯兜底）；
- 解析失败的模块保守不动，交给 bun 原生行为。

性能：1125 个产物全量解析 358ms（单文件 0.32ms）；实际 `onLoad` 只触发依赖闭包内的
8 个模块。

跨 chunk 依赖的处理：**三个 chunk 必须在同一次 Wakaru 调用里解包**（工具会一起
链接跨文件引用），产物合并进同一目录，模块互引用即自洽。

Wakaru 对少数无法安全拆分的模块以非零退出报错（当前 3 个）——其余产物有效，
`ensureUnpacked` 按产物数量容错放行。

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
| Figma       | d2c-figma           | 主体                     | 1 个入库样本           | ⚠️ 检出漂移（auto-layout 字段）     |
| MasterGo    | d2c-master          | 字重分支                 | 1 个入库样本           | ⚠️ 检出漂移（root-artboard 命名）   |
| Photoshop   | d2c-ps / d2c-ps-uxp | 层序翻转、ddsType        | 无                     | 未验证（照抄源码语义）              |
| Adobe XD    | d2c-xd              | 行高来源分支             | 无                     | 未验证（照抄源码语义）              |
| Sketch 上传 | 无标记（直通）      | 无转换（文档即内部模型） | 无                     | 透传；上传入口仅 Mac 插件，无黑盒可对拍 |

## 层级树（design-tree.ts）

`buildLayerTree(SketchDocument)` 只依赖内部模型自身的 `parentID` 建树，对全格式一致。
验证方式：建树结果的父子对与**源文档嵌套树**（转换器正向规则构造的真实树）逐对比较，
6 个 Figma 样本 1339/1339 全等。语义要点：

- `parentID` 指向**最近存活祖先**：纯分组节点（groupLayer 且无切图）被转换器提升时
  不占位，其子层的 parentID 直接指向提升宿主——即 HTML 渲染所需的视觉父；
- 与蓝湖 Icfe 的两处刻意差异：父缺失时挂画板（蓝湖丢弃节点）、画板判定放宽为
  "parentID 缺失或 null"（转换器总是写出该字段）。

## 已知约束

- **转换器定位特征**：含 `"d2c-figma"` 且含 `"sketchPlugin"` 的模块。若蓝湖重构导致
  特征消失，`locateConverterModule()` 会抛错（不会静默取错模块）。
- **Wakaru 版本固定**：产物模块命名（`module-<原始id>.js`）与解包行为依赖其版本，
  见 `lib.ts` 的 `WAKARU_VERSION`。
- **少数模块解包报错**：Wakaru 对无法安全拆分的模块非零退出（当前 3 个），但其余
  产物有效，`ensureUnpacked` 按产物数量容错放行。
- **黑盒加载依赖 bun**：兼容层利用 bun 的 ESM 内 `require` 注入与内容启发式判型，
  不兼容 Node 执行（工具链全程 bun，成立）。
- **只覆盖转换器语义**：黑盒输出是蓝湖内部模型（`sketchPlugin` 格式），与源格式
  JSON 是两个 schema。
