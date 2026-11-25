# Swan Lake

蓝湖 (Lanhu) MCP server，TypeScript 实现。

## 客户端接入（stdio）

蓝湖 Cookie 经 `LANHU_COOKIE` 环境变量注入。

```json
{
  "mcpServers": {
    "swan-lake": {
      "command": "bun",
      "args": ["run", "/path/to/swan-lake/src/index.ts"],
      "env": {
        "LANHU_COOKIE": "<your-cookie>"
      }
    }
  }
}
```

## 开发

```bash
bun install

bun run dev        # 以 stdio 模式启动 server
bun run build      # 打包到 dist/（publish 前会自动执行）
bun run test       # 跑测试
bun run typecheck  # 类型检查
bun run check      # biome lint + format 检查
bun run format     # biome 格式化
```
