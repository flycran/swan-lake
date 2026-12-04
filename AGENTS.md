# swan-lake

蓝湖 (Lanhu) MCP server。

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
