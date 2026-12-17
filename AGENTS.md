# swan-lake

蓝湖 (Lanhu) 产品工具 MCP server：团队项目、产品文档、总看板、设计图。

## 运行时

开发工具链（脚本、测试、打包）只能用 `Bun`；发布产物需在 Node 下运行。

```bash
bun install
bun run test         # 主测试集
bun run typecheck
bun run check        # biome lint + format
```

> 更多查看`package.json`

## 贡献

见 [CONTRIBUTING.md](CONTRIBUTING.md)。

<!-- CODEGRAPH_START -->
## CodeGraph

In repositories indexed by CodeGraph (a `.codegraph/` directory exists at the repo root), reach for it BEFORE grep/find or reading files when you need to understand or locate code:

- **MCP tool** (when available): `codegraph_explore` answers most code questions in one call — the relevant symbols' verbatim source plus the call paths between them, including dynamic-dispatch hops grep can't follow. Name a file or symbol in the query to read its current line-numbered source. If it's listed but deferred, load it by name via tool search.
- **Shell** (always works): `codegraph explore "<symbol names or question>"` prints the same output.

If there is no `.codegraph/` directory, skip CodeGraph entirely — indexing is the user's decision.
<!-- CODEGRAPH_END -->
