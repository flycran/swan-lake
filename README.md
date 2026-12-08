<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/banner-dark.png">
  <img src="assets/brand/banner-light.png" width="520px" alt="Swan Lake" width="720">
</picture>

---

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![MCP](https://img.shields.io/badge/MCP-Compatible-green.svg)](https://modelcontextprotocol.io/)
[![version](https://img.shields.io/npm/v/@swan-lake/mcp.svg)](https://www.npmjs.com/package/@swan-lake/mcp)
[![Release](https://img.shields.io/github/v/release/flycran/swan-lake)](https://github.com/flycran/swan-lake/releases)
[![CI](https://github.com/flycran/swan-lake/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/flycran/swan-lake/actions/workflows/ci.yml)

</div>

蓝湖 (Lanhu) 设计图 MCP server，TypeScript 实现。

通过[MCP](https://modelcontextprotocol.io/)向Agent提供访问蓝湖设计设计图的能力。查询设计图、读取设计图底图与结构和样式、在虚拟JS运行时执行脚本查询布局和样式、导出整图 / 切图 / 任意图层截图。提升设计还原、设计走查和设计稿转代码的能力。

> 蓝湖官方 MCP（[LanhuMCP](https://lanhumcp.com)）已发布，本项目仍将持续更新维护。欢迎[报告问题](https://github.com/flycran/swan-lake/issues/new?labels=bug)、[提交想法](https://github.com/flycran/swan-lake/issues/new?labels=enhancement)、[参与贡献](CONTRIBUTING.md)。

> 免责声明：本项目与蓝湖官方无关联；使用者需自行确认账号权限与蓝湖服务条款。

## 🤝帮我接入

把下面这句发给 AI 客户端：

```text
帮我接入 [Swan Lake](github.com/flycran/swan-lake#快速开始)
```

手动配置见 [快速开始](#快速开始)。

## ✨为什么是 Swan Lake

### 虚拟 DOM，而不是原始 JSON

蓝湖接口返回的是各设计工具的源 JSON，层级、坐标、颜色、字体分散在源格式各自的字段里；要还原 UI，得先把这些字段翻译成渲染语义。Swan Lake 在读取时完成归一化，直接输出带`style`样式的类 HTML 节点，AI 按 DOM 树就能理解布局，就跟你在蓝湖面板看到的一样。

```xml
<view>
  <text style="font-size: 28px; color: #33333">Swan Lake</text>
</view>
```

### VDOM Runtime：即时计算

Swan Lake 通过 `runDesignRuntime` 在虚拟 DOM 上提供了一个轻量 JS 运行时。运行时不启动浏览器，毫秒级启动。LLM 不必把整棵图层树塞进上下文，而是写一段脚本查询、计算，只读取真正需要的信息。运行时和 `getDesignVdom` 的底图固定为 1x，目测像素可以直接当作画板坐标；导出类工具仍默认 2x。

```js
console.table(
  [...document.querySelectorAll('text')]
    .filter((e) => parseFloat(e.style.fontSize) >= 24)
    .map((e) => ({ text: e.textContent, size: e.style.fontSize, color: e.style.color })),
);

// 定位图层：完整命中栈、按文本、按图层名、可切图层清单
console.log(document.elementsFromPoint(24, 24));
console.log(document.findByText('设置'));
console.log([...document.querySelectorAll('[name*="设置"]')]);
console.log([...document.querySelectorAll('[slice~="svg"]')]);
```

### 多来源支持

Swan Lake 读取蓝湖的源数据并自行归一化，从设计之初就兼容从任何工具导入蓝湖的设计图。目前 Figma 与 MasterGo 已有完整样本，通过脚本检查保证与蓝湖内核结果严格一致。

### 与主流方案的对比

| 项目             | Swan Lake                                                   | [官方 MCP](https://lanhumcp.com) | [dsphper/lanhu-mcp](https://github.com/dsphper/lanhu-mcp) | [MrDgbot/lanhu-mcp](https://github.com/MrDgbot/lanhu-mcp) |
| ---------------- | ----------------------------------------------------------- | -------------------------------- | --------------------------------------------------------- | --------------------------------------------------------- |
| 实现             | TypeScript                                                  | 官方闭源客户端（Node 24）        | Python + Playwright                                       | TypeScript                                                |
| 设计数据形态     | 带计算样式的虚拟 DOM                                        | 原始设计 JSON + 素材             | 设计总览、局部裁图、HTML+CSS 参考                         | HTML+CSS、Design Tokens、图层树                           |
| 任意脚本查询     | ✅ `runDesignRuntime`                                       | —                                | —                                                         | —                                                         |
| 依赖真实浏览器   | 否，linkedom 虚拟 DOM                                       | 登录用 Playwright                | 是，需要 Chromium                                         | 否                                                        |
| 设计图与截图对比 | ✅ `compareDesignImage`（实验性）                           | —                                | —                                                         | —                                                         |
| 产品文档         | ✅ Axure 页面 HTML / 截图；PDF、Office 源文件下载（实验性） | 未确认                           | Axure 页面文本与截图                                      | 未确认                                                    |
| 费用/额度        | 免费开源                                                    | 免费 10 次（累计），Pro 不限次   | 免费开源                                                  | 免费开源                                                  |
| 主要定位         | 设计数据读取、还原与走查                                    | 官方设计读取，按次计费           | 需求分析 + 团队知识库                                     | 设计稿转代码                                              |

以上对比依据各项目公开文档整理，能力范围以其最新说明为准；官方免费额度为账户累计次数，以个人中心显示为准。

## 🧪可靠性是怎么保证的

Swan Lake 希望你在它这里看到的效果，和蓝湖网站上一模一样。

为此，Swan Lake 会把两边对同一份设计稿的生成结果放在一起严格比对：你在蓝湖看到的每一个节点，大小、位置和样式都要和 Swan Lake 的解析结果一致。

Swan Lake 会检查蓝湖接口返回的数据结构有没有变。比对或检查发现不一致时，修复方案马上就能落地。

## 📋要求

- 使用：Node.js 20+
- 开发与发布：Bun 1.4.2（见 `packageManager`）
- 浏览器：可选。产品文档的页面截图需要 Chromium，推荐 `npx playwright-core install chromium`；不安装也能使用其它功能

### 关于浏览器内核

默认只用 Playwright 管理的 Chromium，不会自动探测或用你系统里的浏览器。不装内核时，除产品文档截图外的功能都正常。

```bash
npx playwright-core install chromium
```

已经装了 Chrome / Edge，也可以用环境变量指定，任选一个：

| 变量                           | 说明                                                     |
| ------------------------------ | -------------------------------------------------------- |
| `SWAN_LAKE_BROWSER_EXECUTABLE` | 浏览器可执行文件路径                                     |
| `SWAN_LAKE_BROWSER_CHANNEL`    | `chrome` / `msedge` / `chromium`，使用系统已安装的浏览器 |
| `SWAN_LAKE_BROWSER_CDP`        | 已开启调试端口的浏览器地址，如 `http://127.0.0.1:9222`   |

同时设置多个会报配置冲突。详细说明见 [工具参考](https://github.com/flycran/swan-lake/blob/main/docs/tools.md#浏览器可选)。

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
      "args": ["-y", "@swan-lake/mcp@latest"],
      "env": {
        "LANHU_COOKIE": "<your-cookie>"
      }
    }
  }
}
```

Claude Code 可以直接用命令注册：

```bash
claude mcp add swan-lake -e LANHU_COOKIE=<your-cookie> -- npx -y @swan-lake/mcp@latest
```

## 🧰工具

| 工具                                 | 用途                                           |
| ------------------------------------ | ---------------------------------------------- |
| `listTeams`                          | 列出当前账号加入的全部团队                     |
| `listTeamProjects`                   | 列出指定团队下的全部项目                       |
| `listProjectSectors`                 | 列出项目下的分组                               |
| `listProjectImages`                  | 列出项目下的画板（可按分组过滤、搜索、分页）   |
| `getProjectBoardMap`（实验性）       | 按画板位置生成总看板大纲（区域 / 邻近组 / 行） |
| `getDesignVdom`                      | 获取画板底图与虚拟 DOM（HTML）                 |
| `runDesignRuntime`                   | 在画板虚拟 DOM 上执行 JS，读取布局与计算样式   |
| `downloadDesignImage`                | 下载整张画板原图                               |
| `downloadDesignSlice`                | 按 `lid` 导出切图（PNG / SVG）                 |
| `getDesignNodeImage`                 | 按 `lid` 从底图裁剪截图                        |
| `compareDesignImage`（实验性）       | 设计图与实现截图对比，返回差异区域与候选图层   |
| `listProductDocuments`（实验性）     | 列出项目下的产品文档                           |
| `downloadProductDocuments`（实验性） | 下载 PDF / Word / PPT / Excel 源文件           |
| `getProductDocumentPages`（实验性）  | 读取 Axure 文档的页面目录                      |
| `getProductDocumentPage`（实验性）   | 读取 Axure 单个页面的 HTML 或截图              |

完整的参数、返回值和示例见 [工具参考](https://github.com/flycran/swan-lake/blob/main/docs/tools.md)。

### 典型流程

1. 从蓝湖 URL 读取项目与画板：`?pid=<project_id>`、`?image_id=<image_id>`。
2. 不知道项目 ID 时，用 `listTeams` / `listTeamProjects` 列出项目。
3. 只有项目 ID 时，先用 `listProjectSectors` / `listProjectImages` 定位画板；如果项目靠画板位置而不是目录分组，先用 `getProjectBoardMap` 看空间关系。
4. 用 `getDesignVdom` 同时拿到底图（1x，目测坐标即设计坐标）和虚拟 DOM，先理解视觉，再按 `lid` / `name` / `[slice]` 定位结构。
5. 需要精确数值时用 `runDesignRuntime`：按文本用 `document.findByText`，按名称用 `[name="…"]`，坐标命中用 `document.elementsFromPoint`；再读取 `element.style` / `element.layout`。
6. 按需导出：整图用 `downloadDesignImage`，切图用 `downloadDesignSlice`，任意节点用 `getDesignNodeImage`。
7. 还原后走查：用 `compareDesignImage` 对比设计图与实现截图，按差异区域和候选 `lid` 定位问题。

## 📤输出说明

- 图片类工具默认直接返回 MCP image 内容，适合 AI 直接查看。
- 传 `output: "path"` 时，文件写入系统临时目录，并返回绝对路径。文件名会做安全清洗并附加哈希，避免撞名。
- 图片输出默认统一为 `2x`：源不是 2x（1x/3x/4x）时重采样到 2x；`scale` 可显式改目标倍率（`scale=1` → 1x）。
- `getDesignVdom` 的 `include_image` 和 `runDesignRuntime` 的底图固定为 `1x`（看图和定位用）；导出类工具仍默认 `2x`。
- 批量切图 / 截图时，单个图层失败不会影响其他图层，失败项以文本列出。

详细行为与参数默认值查看 [工具参考](https://github.com/flycran/swan-lake/blob/main/docs/tools.md)。

## 🔒安全提示

`LANHU_COOKIE` 等同于蓝湖账号的登录凭证：

- 只通过环境变量或密钥管理工具注入，不要写入仓库、日志或共享配置。
- 不要把带真实 Cookie 的 MCP 配置提交到版本库。
- 怀疑泄露时，在蓝湖退出登录使旧会话失效，并重新获取 Cookie。

## 📚深入文档

- [工具参考](docs/tools.md)
- [蓝湖前端逆向工程](docs/reverse-runbook.md)
- [标注文本对比脚本](docs/design-compare.md)
- [贡献指南](CONTRIBUTING.md)

## 📄License

[MIT](LICENSE)
