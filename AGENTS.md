# swan-lake

蓝湖 (Lanhu) 产品工具 MCP server：团队项目、产品文档、总看板、设计图。

## 贡献

见 [CONTRIBUTING.md](CONTRIBUTING.md)。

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

<!-- CODEGRAPH_START -->
## CodeGraph

In repositories indexed by CodeGraph (a `.codegraph/` directory exists at the repo root), reach for it BEFORE grep/find or reading files when you need to understand or locate code:

- **MCP tool** (when available): `codegraph_explore` answers most code questions in one call — the relevant symbols' verbatim source plus the call paths between them, including dynamic-dispatch hops grep can't follow. Name a file or symbol in the query to read its current line-numbered source. If it's listed but deferred, load it by name via tool search.
- **Shell** (always works): `codegraph explore "<symbol names or question>"` prints the same output.

If there is no `.codegraph/` directory, skip CodeGraph entirely — indexing is the user's decision.
<!-- CODEGRAPH_END -->
