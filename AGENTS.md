# swan-lake

蓝湖 (Lanhu) MCP server。

## 运行时

开发工具链（脚本、测试、打包）只能用 `Bun`，不要为兼容改用 Node；发布产物需在 Node 下运行。

```bash
bun install
bun run test         # 主测试集
bun run typecheck
bun run check        # biome lint + format
```

> 更多查看`package.json`

## 转换器差分验证

`src/lanhu/design-convert.ts` 的转换语义有上游黑盒对拍（`reverse:*` 脚本）。需要时详情查看 `docs/reverse-runbook.md`。
