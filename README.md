# 🦢Swan Lake

![npm version](https://img.shields.io/npm/v/@swan-lake/mcp.svg)
![ci](https://github.com/flycran/swan-lake/actions/workflows/ci.yml/badge.svg?branch=main)

蓝湖 (Lanhu) 设计图 MCP server，TypeScript 实现。

它把蓝湖项目里的设计数据暴露给支持 [Model Context Protocol](https://modelcontextprotocol.io/) 的 AI 客户端：列出分组与画板、读取设计图底图与虚拟 DOM、执行脚本查询布局和样式、导出整图 / 切图 / 任意图层截图。适合设计还原、设计走查和设计稿转代码等场景。

> 蓝湖官方 MCP（[LanhuMCP](https://lanhumcp.com)）已发布，本项目仍将持续更新维护。欢迎[报告问题](https://github.com/flycran/swan-lake/issues/new?labels=bug)、[提交想法](https://github.com/flycran/swan-lake/issues/new?labels=enhancement)、[参与贡献](https://github.com/flycran/swan-lake/pulls)。

> 免责声明：本项目与蓝湖官方无关联；使用者需自行确认账号权限与蓝湖服务条款。

## 🤝帮我接入

把下面这句发给 AI 客户端：

```text
帮我接入 [Swan Lake](github.com/flycran/swan-lake)
```

手动配置见 [快速开始](#快速开始)。

## ✨为什么是 Swan Lake

### 虚拟 DOM，而不是原始 JSON

蓝湖接口返回的是各设计工具的源 JSON，层级、坐标、颜色、字体分散在源格式各自的字段里；要还原 UI，得先把这些字段翻译成渲染语义。Swan Lake 在读取时完成归一化，直接输出带`style`样式的类 HTML 节点，AI 按 DOM 树就能理解布局，就跟你在蓝湖面板看到的一样。

### VDOM Runtime：需要什么就算什么

Swan Lake 通过 `runDesignRuntime` 在虚拟 DOM 上提供了一个轻量 JS 运行时。LLM 不必把整棵图层树塞进上下文，而是写一段脚本查询、计算，只返回真正需要的结果。运行时基于 linkedom，不启动真实浏览器，没有页面加载和截图开销；结果通过 `console.*` 输出，其余内容不会进入上下文。脚本里的 `root` 是画板根元素，即 `document.artboardElement` 的别名。

```js
// 统计并筛选标题文本，其余数据不进入上下文
console.table(
  [...root.querySelectorAll('text')]
    .filter((e) => parseFloat(e.style.fontSize) >= 24)
    .map((e) => ({ text: e.textContent, size: e.style.fontSize, color: e.style.color })),
);
```

### 多来源支持

Swan Lake 读取蓝湖的源数据并自行归一化，理论上兼容从任何工具导入蓝湖的设计图。目前 Figma 与 MasterGo 有完整样本，转换语义与蓝湖前端逐值对拍通过；Photoshop 与 Adobe XD 的转换链路已实现，但尚无样本验证，属于理论兼容。

### 与主流方案的对比

| 项目             | Swan Lake                         | [官方 MCP](https://lanhumcp.com) | [dsphper/lanhu-mcp](https://github.com/dsphper/lanhu-mcp) | [MrDgbot/lanhu-mcp](https://github.com/MrDgbot/lanhu-mcp) |
| ---------------- | --------------------------------- | -------------------------------- | --------------------------------------------------------- | --------------------------------------------------------- |
| 实现             | TypeScript                        | 官方闭源客户端（Node 24）        | Python + Playwright                                       | TypeScript                                                |
| 设计数据形态     | 带计算样式的虚拟 DOM              | 原始设计 JSON + 素材             | 设计总览、局部裁图、HTML+CSS 参考                         | HTML+CSS、Design Tokens、图层树                           |
| 任意脚本查询     | ✅ `runDesignRuntime`             | —                                | —                                                         | —                                                         |
| 依赖真实浏览器   | 否，linkedom 虚拟 DOM             | 登录用 Playwright                | 是，需要 Chromium                                         | 否                                                        |
| 设计图与截图对比 | ✅ `compareDesignImage`（实验性） | —                                | —                                                         | —                                                         |
| 费用/额度        | 免费开源                          | 免费 10 次（累计），Pro 不限次   | 免费开源                                                  | 免费开源                                                  |
| 主要定位         | 设计数据读取、还原与走查          | 官方设计读取，按次计费           | 需求分析 + 团队知识库                                     | 设计稿转代码                                              |

以上对比依据各项目公开文档整理，能力范围以其最新说明为准；官方免费额度为账户累计次数，以个人中心显示为准。Swan Lake 的取舍是把设计数据以最接近渲染的形式交给 AI，而不是预先写死分析结果——需要什么就查什么，查询方式不受工具预设限制。

## 🧪可靠性是怎么保证的

Swan Lake 希望你在它这里看到的效果，和蓝湖网站上一模一样。

为此，Swan Lake 会把两边对同一份设计稿的生成结果放在一起严格比对：你在蓝湖看到的每一个节点，大小、位置和样式都要和 Swan Lake 的解析结果一致。这套解析代码是独立实现的，用 TypeScript 编写，不包含蓝湖的代码。

蓝湖的接口和页面逻辑会更新，所以 Swan Lake 也会检查蓝湖接口返回的数据结构有没有变（对照仓库里的 `lanhu-api-reverse.openapi.json`）。比对或检查发现不一致时，通常说明蓝湖那边改了；维护者会先确认原因，再按新行为调整，并重新验证结果是否仍然一致。

视觉对比使用的是一份拷贝自真实项目的元数据，随仓库一起维护；仓库和测试里的样本都是这类元数据，没有生产设计数据。比对时下载的文件只留在本地，不进入版本库。比对通过只代表当前样本一致。

## 📋要求

- 使用：Node.js 20+
- 开发与发布：Bun 1.4.2（见 `packageManager`）

## 🚀快速开始

### 1. 获取蓝湖 Cookie

`LANHU_COOKIE` 是蓝湖 Web 端的登录态 Cookie：

1. 浏览器登录 [https://lanhuapp.com/web/](https://lanhuapp.com/web/)。
2. 打开开发者工具 → Network，任选一个发往 `lanhuapp.com` 的请求。
3. 复制 Request Headers 中的完整 `Cookie` 值。

- 让 AI 助手自动获取：[LLM 自动获取 Cookie 指南](docs/llm-cookie.md)

Cookie 在 server 启动时读取一次，修改后需要重启 MCP client / server。

### 2. 配置 MCP client

Claude Desktop、Cursor 等客户端的配置文件：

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

常见配置位置：

- Claude Desktop：macOS `~/Library/Application Support/Claude/claude_desktop_config.json`；Windows `%APPDATA%\Claude\claude_desktop_config.json`；Linux `~/.config/Claude/claude_desktop_config.json`
- Cursor：全局 `~/.cursor/mcp.json`，或项目内 `.cursor/mcp.json`

Claude Code 可以直接用命令注册：

```bash
claude mcp add swan-lake -e LANHU_COOKIE=<your-cookie> -- npx -y @swan-lake/mcp
```

Windows 下 `command` 需改为 `cmd`，`args` 前置 `/c`：

```json
{
  "command": "cmd",
  "args": ["/c", "npx", "-y", "@swan-lake/mcp"]
}
```

也可以全局安装后直接运行：

```bash
npm install -g @swan-lake/mcp
swan-lake
```

## 🧰工具

| 工具                           | 用途                                              |
| ------------------------------ | ------------------------------------------------- |
| `listProjectSectors`           | 列出项目下的分组，可展开分组内画板                |
| `listProjectImages`            | 列出项目下的画板（可按分组过滤、搜索、分页）      |
| `getDesignVdom`                | 获取画板底图与虚拟 DOM（HTML），元素带 `lid` 标记 |
| `runDesignRuntime`             | 在画板虚拟 DOM 上执行 JS，读取布局与计算样式      |
| `downloadDesignImage`          | 下载整张画板原图                                  |
| `downloadDesignSlice`          | 按 `lid` 导出切图（PNG / SVG）                    |
| `getDesignNodeImage`           | 按 `lid` 从底图裁剪任意图层截图                   |
| `compareDesignImage`（实验性） | 设计图与实现截图对比，返回差异区域与候选图层      |

完整的参数、返回值和示例见 [工具参考](https://github.com/flycran/swan-lake/blob/main/docs/tools.md)。

### 典型流程

1. 从蓝湖 URL 读取项目与画板：`?pid=<project_id>`、`?image_id=<image_id>`。
2. 只有项目 ID 时，先用 `listProjectSectors` / `listProjectImages` 定位画板；也可以直接用唯一的画板名称。
3. 用 `getDesignVdom` 同时拿到底图和虚拟 DOM，先理解视觉，再按 `lid` 定位结构。
4. 需要精确数值时用 `runDesignRuntime` 读取 `element.style` / `element.layout`。
5. 按需导出：整图用 `downloadDesignImage`，切图用 `downloadDesignSlice`，任意节点用 `getDesignNodeImage`。
6. 还原后走查：用 `compareDesignImage` 对比设计图与实现截图，按差异区域和候选 `lid` 定位问题。

## 📤输出说明

- 图片类工具默认直接返回 MCP image 内容，适合 AI 直接查看。
- 传 `output: "path"` 时，文件写入系统临时目录的 `swan-lake/` 命名空间，并返回绝对路径。文件名会做安全清洗并附加哈希，避免撞名。
- `scale` 默认 `2`（蓝湖接口原图即设计标注的 2x）；传 `1` 会重采样为一半尺寸。
- 批量切图 / 截图时，单个图层失败不会影响其他图层，失败项以文本列出。

详细行为与参数默认值以 [工具参考](https://github.com/flycran/swan-lake/blob/main/docs/tools.md) 为准。

## 🔒安全提示

`LANHU_COOKIE` 等同于蓝湖账号的登录凭证：

- 只通过环境变量或密钥管理工具注入，不要写入仓库、日志或共享配置。
- 不要把带真实 Cookie 的 MCP 配置提交到版本库。
- 怀疑泄露时，在蓝湖退出登录使旧会话失效，并重新获取 Cookie。

## 🧑‍💻开发

> 开发工具链（脚本、测试、打包）只能使用 Bun，纯 Node.js 无法正常开发；发布产物在 Node 下运行。

```bash
bun install

bun run dev        # 以 stdio 模式启动 server
bun run build      # 打包到 dist/
bun run test       # 跑测试
bun run typecheck  # 类型检查
bun run check      # biome lint + format 检查
bun run format     # biome 格式化

bun run check:dist     # 构建并在 Node 下验证 MCP 握手
bun run release:verify # 发布前完整校验（check + typecheck + test + check:dist）
```

`npm pack` / `npm publish` 会通过 `prepack` 自动执行 `check:dist`，确保发布的是本次源码构建出的产物。

## 📦发布

推送到 `v*` tag 会触发 `.github/workflows/release.yml`：完整校验后通过 npm Trusted Publishing（OIDC，无需 `NPM_TOKEN`）发布，并创建 GitHub Release。

首次发布需要先完成一次 bootstrap 创建 npm 包并配置 Trusted Publishing，详见 [发布流程](https://github.com/flycran/swan-lake/blob/main/docs/release.md)。

## 📚深入文档

- [工具参考](https://github.com/flycran/swan-lake/blob/main/docs/tools.md)
- [发布流程](https://github.com/flycran/swan-lake/blob/main/docs/release.md)
- [蓝湖前端逆向差分流水线](https://github.com/flycran/swan-lake/blob/main/docs/reverse-runbook.md)
- [标注文本对比脚本](https://github.com/flycran/swan-lake/blob/main/scripts/design-compare/README.md)

## 📄License

[MIT](https://github.com/flycran/swan-lake/blob/main/LICENSE)
