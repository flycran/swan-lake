# Swan Lake

蓝湖 (Lanhu) MCP server，TypeScript 实现。

## 客户端接入（stdio）

需要 Node 20+。蓝湖 Cookie 经 `LANHU_COOKIE` 环境变量注入。

```json
{
  "mcpServers": {
    "swan-lake": {
      "command": "npx",
      "args": ["-y", "@swan-lake/mcp"],
      "env": {
        "LANHU_COOKIE": "<your-cookie>"
      }
    }
  }
}
```

Windows 下 `command` 需改为 `cmd`，`args` 前置 `/c npx`。

## 验证样本

- `demo.fig` — 项目验证用的设计图案例：可导入 Figma，再用 Figma 插件推送蓝湖。
- `mocks/` — 测试与差分验证用的样本（设计源 JSON、API 响应样本）。

## 开发

> 项目依赖`Bun`运行时，纯`NodeJs`无法正常开发

```bash
bun install

bun run dev        # 以 stdio 模式启动 server
bun run build      # 打包到 dist/（publish 前会自动执行）
bun run test       # 跑测试
bun run typecheck  # 类型检查
bun run check      # biome lint + format 检查
bun run format     # biome 格式化
```

深入文档：

- 蓝湖前端逆向差分流水线：`docs/reverse-runbook.md`
- 标注文本对比脚本：`scripts/design-compare/README.md`
