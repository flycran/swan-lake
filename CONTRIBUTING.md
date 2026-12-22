# 贡献指南

感谢你参与 Swan Lake。本项目通过 MCP 把蓝湖的团队、项目、产品文档、总看板和设计图开放给 Agent。报告问题、补充样本、改进文档和提交代码都欢迎。

## 可以贡献什么

- 报告可复现的问题，或提出有明确使用场景的功能建议。提交前请先搜索已有 issue，并使用[仓库的 Issue 模板](https://github.com/flycran/swan-lake/issues/new/choose)。
- 修正文档、示例和错误提示。
- 修复 bug、补充测试、适配新的设计源或蓝湖接口。
- 提供脱敏后的最小复现和样本。

> 不要在 issue、PR、日志或提交中粘贴真实的 `LANHU_COOKIE`、token、企业内部设计稿直链或生产设计数据。怀疑 Cookie 泄漏时，先在蓝湖退出登录使旧会话失效。

## 开始之前

- 小修复和文档改动可以直接提 PR。
- 新增工具、修改工具参数或返回结构、改变转换语义、做较大重构时，请先开 issue 说明使用场景、方案和影响范围，确认方向后再动手。
- 一个 PR 只做一件事，避免把无关格式化、重命名和功能改动混在一起。
- 由于 MCP 的特殊性，不需要让工具本身严格向后兼容。破坏性变更只指使用者需要自行调整的使用方式。这类变更要在 PR 中说明理由和迁移方式。

## 本地开发

### 环境

- **Bun 1.4.2**：安装依赖、运行脚本、测试和构建。
- **Node.js 20+**：运行发布产物。

版本以 `package.json` 的 `packageManager` 和 `mise.toml` 为准。脚本、测试、构建统一使用 Bun，不要用 yarn 或 pnpm。

```bash
gh repo fork flycran/swan-lake --clone
cd swan-lake
git switch -c fix/some-issue # 按照实际的 issue 命名
mise install # 或者自行准备 Bun V1.4.2 以上环境
bun install --frozen-lockfile
```

### 命令

多词命令统一使用 `命名空间:任务`，单命令保持无前缀。

| 命令                      | 用途                                           |
| ------------------------- | ---------------------------------------------- |
| `bun run inspector`       | 启动 SDK 的 inspector 面板                     |
| `bun run build`           | 打包                                           |
| `bun run format`          | 格式化                                         |
| `bun run check`           | 风格检查                                       |
| `bun run test`            | 运行测试                                       |
| `bun run typecheck`       | 类型检查                                       |
| `bun run gen:api`         | 从契约生成 `src/api`                           |
| `bun run check:api`       | 校验 `src/api` 与生成结果一致                  |
| `bun run check:contract`  | 用真实接口校验响应符合契约                     |
| `bun run check:dist`      | 构建后在 Node 下验证 MCP 初始化握手            |
| `bun run verify`          | 完整检查：风格、类型、测试、生成产物和构建冒烟 |
| `bun run preview:render`  | 启动渲染预览服务                               |
| `bun run preview:codegen` | 启动设计图转代码预览服务                       |
| `bun run preview:group`   | 启动分组算法预览服务                           |
| `bun run compare:design`  | 对比本地虚拟 DOM 与蓝湖官方标注结果            |
| `bun run compare:convert` | 对比自研转换器与蓝湖官方转换器                 |
| `bun run compare:all`     | 依次运行全部蓝湖行为对比                       |
| `bun run reverse:prepare` | 下载并解包蓝湖官方前端产物                     |

### 项目结构

| 路径                 | 内容                                                                |
| -------------------- | ------------------------------------------------------------------- |
| `src/index.ts`       | 入口                                                                |
| `src/description.md` | server 级说明，随 MCP 握手常驻 Agent 上下文                         |
| `src/tools/`         | 每个工具一个目录，含定义、输入 schema、实现、测试和模型侧说明 `.md` |
| `src/lanhu/`         | 蓝湖相关                                                            |
| `mocks/`             | 入库测试样本                                                        |
| `scripts/`           | 开发工具                                                            |

## 开发约定

### 代码

- 严格的类型安全。
- 用 Biome 统一风格。
- `src/api/**` 由 `bun run gen:api` 从 `lanhu-api-reverse.openapi.json` 生成，不要手工修改或格式化。`bun run check:api` 会重新生成并校验，CI 中任何差异都会失败。
- 保持改动局部化。公共工具的行为、参数或返回结构变化时，同步更新测试与文档。
- 注释解释原因、约束和取舍，不重复代码已经表达的内容。
- 错误信息要能指导用户下一步操作，不要在错误输出中回显 Cookie、token 等凭据。

### 测试

- 测试与实现放在同一目录，命名为 `*.test.ts`；`tests/**/*.test.ts` 同样会被 Vitest 收集。
- 网络、第三方响应和文件系统边界使用 mock 或 `mocks/` 中的入库样本，测试应离线、确定且可重复。
- 修 bug 时先补一个能复现问题的测试；新增行为要覆盖正常路径、边界和失败路径。
- 不要依赖真实 `LANHU_COOKIE`、个人账号或未脱敏的线上数据。
- 提交前至少运行 `bun run check`、`bun run typecheck` 和 `bun run test`。涉及构建或入口时再运行 `bun run check:dist`。

以下内容不要提交到仓库：

- `dist/`、`node_modules/`、`coverage/`
- `.reverse/`、`.playwright-mcp/` 等本地缓存、解包产物和登录态
- `.env`、带真实 Cookie 的 MCP 配置或任何其他凭据

## 按改动类型补充验证

### 新增或修改 MCP 工具

- [ ] 在 `src/tools/<name>/<name>Tool.ts` 定义输入 schema 和实现，公共参数优先复用 `src/utils/schema.ts`。
- [ ] 在 `src/tools/index.ts` 注册新工具。
- [ ] 用同目录 `*.test.ts` 覆盖正常、边界和错误路径，mock 蓝湖接口与资产处理。
- [ ] 同步模型侧说明：参数含义写在 zod `.describe()`，工具用途、返回语义和易误解行为写在同目录 `<name>.md`；如果任务路由变化，更新 `src/description.md`。
- [ ] 更新 README 的工具表；设计层面的变化更新 [工具设计](docs/tools.md)。
- [ ] 运行 `bun run check:dist`，确认发布产物仍能完成 MCP 握手。

### 设计源转换与渲染

- 转换规则以蓝湖官方转换器为黑盒基线，对拍流程见 [蓝湖前端逆向](docs/reverse-runbook.md)。
- 修改转换器后运行 `bun run compare:convert`，并只使用 `mocks/` 中的入库样本。
- 修改布局、样式或虚拟 DOM 输出后，运行 `bun run compare:design`，按 [标注文本对比](docs/design-compare.md)做校验；没有登录态时可回放已录制的 `official.json`。
- 调整分组算法时，用 `bun run preview:group` 在[分组算法实验台](src/lanhu/grouping/preview/README.md)里验证。
- 不要提交蓝湖线上 chunk、生产设计数据、未脱敏样本或企业设计稿直链。

### 设计图转代码

- 生成器只编译蓝湖提供的转代码元数据，不自行推断图层布局。
- 用 `bun run preview:codegen` 并排检查设计图与生成结果，切换 CSS、内联和 Tailwind 三种格式；预览需要配置 `LANHU_COOKIE` 和 `CONTRACT_CHECK_PROJECT_ID`，默认监听 `http://localhost:6273`。

### 蓝湖 API 与契约

- 接口快照维护在 `lanhu-api-reverse.openapi.json`。接口发生变化时更新快照，再运行 `bun run gen:api` 重新生成 `src/api/**`。
- `bun run check:contract` 需要 `LANHU_COOKIE` 和 `CONTRACT_CHECK_*` 环境变量，配置说明见 [蓝湖前端逆向](docs/reverse-runbook.md)。该检查依赖真实账号，在本地按需运行。

## 文档

文档使用中文，命令和参数以 `package.json` 及实际工具行为为准。每份文档有自己的受众，改动前先确认应该写在哪里：

| 文档                                   | 受众                        | 职责                                              |
| -------------------------------------- | --------------------------- | ------------------------------------------------- |
| `README.md`                            | 第一次接触项目的使用者      | 功能介绍、使用教程、工具表                        |
| `CONTRIBUTING.md`                      | PR 协作者                   | 开发、测试、CI、发布流程和开发者注意事项          |
| `docs/tools.md`                        | 想深入了解工具设计的读者    | 能力分层、虚拟 DOM、运行时、输出约定的设计取舍    |
| `docs/llm-cookie.md`                   | LLM                         | 自动获取 Cookie 的决策流程，只写 LLM 不知道的信息 |
| `src/description.md`                   | 使用 MCP 的 LLM，常驻上下文 | 能力概览和任务 → 工具路由                         |
| `src/tools/<name>/<name>.md`           | 调用该工具的 LLM            | 工具用途、返回语义、易误解的行为                  |
| zod `.describe()`                      | 调用该工具的 LLM            | 单个参数的含义，每个字段至少一句                  |
| `src/lanhu/grouping/preview/README.md` | 深度参与的协作者            | 分组算法实验台的作用和使用方法                    |
| `docs/design-compare.md`               | 深度参与的协作者            | 标注文本对比脚本                                  |
| `docs/reverse-runbook.md`              | 深度参与的协作者            | 蓝湖前端逆向与契约检测                            |

- 会进入 LLM 上下文的文档（`description.md`、工具 `.md`、`.describe()`）要精简，只写 LLM 缺少后容易误解的信息；通用知识不要写。
- 同一信息只维护一处，其他地方用相对链接引用；移动或重命名文档时同步更新引用。
- 用户要求、历史变更和难以维护的关联信息不要写进注释。

## 提交与 PR

1. 从最新的 `main` 创建分支，例如 `feat/team-projects`、`fix/vdom-layout`、`docs/contributing`。
2. 提交信息遵循 [Conventional Commits](https://www.conventionalcommits.org/)；`type(scope)` 保持英文，描述优先使用中文，例如：
   - `feat(tools): 新增团队项目查询`
   - `fix(render): 修正嵌套图层坐标`
   - `docs: 补充贡献指南`
   - 使用者需要自行调整的破坏性变更使用 `!` 或在提交正文中写 `BREAKING CHANGE: <影响与迁移方式>`。
3. 合并 PR 使用 Squash merge，并以 PR 标题作为合入 `main` 的唯一提交信息；Release Please 只解析合入 `main` 的这个提交。
4. PR 标题和正文优先使用中文；标题保持与 Squash 提交相同的语义，描述视情况包含：
   - 改了什么、为什么改
   - 对用户或公开工具的影响；是否需要使用者自行迁移
   - CI 已覆盖的检查结果不要重复写在 PR 描述里
   - 相关 issue
5. CI 会运行 API 生成产物检查、Biome、测试、类型检查、构建产物冒烟和打包检查。提交前运行 `bun run verify` 可以提前覆盖主要检查，结果以 PR checks 为准。

Review 会重点关注行为一致性、测试覆盖、向后兼容和文档同步。合并由维护者完成。

## 版本与发布

[Release Please](https://github.com/googleapis/release-please) 会根据合入 `main` 的 Conventional Commits 维护版本号，并在 Release PR 合并后创建 `v*` tag 和 GitHub Release，然后发布到 npm。`feat` 触发 minor、`fix` 触发 patch、`!` 或 `BREAKING CHANGE` 触发 major；CI 会阻止普通 PR 修改版本号。

## 许可证

本项目采用 [MIT](LICENSE) 许可证。提交 PR 即表示你同意你的贡献按 MIT 许可证发布。
