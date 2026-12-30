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

| 命令                      | 用途                                |
| ------------------------- | ----------------------------------- |
| `bun run inspector`       | 启动 SDK 的 inspector 面板          |
| `bun run build`           | 打包                                |
| `bun run format`          | 格式化                              |
| `bun run check`           | 风格检查                            |
| `bun run test`            | 运行测试                            |
| `bun run typecheck`       | 类型检查                            |
| `bun run gen:api`         | 从契约生成 `src/api`                |
| `bun run check:api`       | 校验 `src/api` 与生成结果一致       |
| `bun run check:contract`  | 用真实接口校验响应符合契约          |
| `bun run check:dist`      | 构建后在 Node 下验证 MCP 初始化握手 |
| `bun run verify`          | 完整检查                            |
| `bun run preview:render`  | 启动渲染预览服务                    |
| `bun run preview:codegen` | 启动代码生成预览服务                |
| `bun run preview:group`   | 启动分组预览服务                    |
| `bun run compare:design`  | 对比本地虚拟 DOM 与蓝湖官方标注结果 |
| `bun run compare:convert` | 对比自研转换器与蓝湖官方转换器      |
| `bun run compare:all`     | 依次运行全部蓝湖行为对比            |

### 本地预览

三个预览页统一为 Bun dev server + React 客户端，公共能力集中在 `src/lanhu/preview/`：

- `server.ts`：图片代理、工作台目录等公共路由；
- `TargetSelector.tsx`：受控的团队 → 项目 → 设计图 Cascader 选择器；搜索框普通文本走搜索，粘贴蓝湖链接时解析参数并定位；
- `useQueryParam.ts`：一个参数一个 Hook，负责该参数与 URL query 的双向同步，支持 string / number / boolean 及其数组；
- `mount.tsx`：统一的 Mantine 主题与根节点挂载。

- [分组预览](src/lanhu/grouping/preview/README.md)
- [渲染预览](src/lanhu/render/preview/README.md)
- [代码生成预览](src/lanhu/codegen/preview/README.md)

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

- 严格的类型安全。
- 用 Biome 统一风格。
- 会被 `bun run build` 打进 `dist` 的依赖写进 `devDependencies`；`dependencies` 只留构建时 `--external` 的运行时依赖。
- `src/api/**` 由 `bun run gen:api` 从 `lanhu-api-reverse.openapi.json` 生成，不要手工修改或格式化。
- 单元测试不要依赖真实 `LANHU_COOKIE`、个人账号或未脱敏的线上数据。
- `src/lanhu/design/convert.ts` 和 `src/lanhu/render/style.ts` 以蓝湖官方行为为基准，分别由 `bun run compare:convert` 和 `bun run compare:design` 验证，不纳入 Vitest 单元覆盖率门槛。
- 提交前运行 `bun run verify`。
- 会进入 LLM 上下文的文档（`description.md`、工具 `.md`、`.describe()`）要考虑上下文成本，不要塞进无用的信息。

## 提交与 PR

- 提交信息遵循 [Conventional Commits](https://www.conventionalcommits.org/)；描述优先使用中文，例如：
  - `feat(tools): 新增团队项目查询`
  - `fix(render): 修正嵌套图层坐标`
- 合并 PR 使用 Squash merge，并以 PR 标题作为合入 `main` 的唯一提交信息。
- PR 标题和正文优先使用中文；标题保持与 Squash 提交相同的语义，描述视情况包含：
  - 改了什么、为什么改
  - 对用户或公开工具的影响；是否需要使用者自行迁移
  - CI 覆盖的检查不要在 PR 里描述（运行了什么检查，通过了多少个测试等）
  - 相关 issue

## 版本与发布

项目使用[Release Please](https://github.com/googleapis/release-please) 发版。

## 许可证

本项目采用 [MIT](LICENSE) 许可证。提交 PR 即表示你同意你的贡献按 MIT 许可证发布。
