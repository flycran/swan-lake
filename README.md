<div align="center">

<picture>

  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/banner-dark.png">

  <img src="assets/brand/banner-light.png" width="520px" alt="Swan Lake" width="720">

</picture>

---

![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)
![MCP](https://img.shields.io/badge/MCP-Compatible-green.svg)
![version](https://img.shields.io/npm/v/@swan-lake/mcp.svg)
![Release](https://img.shields.io/github/v/release/flycran/swan-lake)
![CI](https://github.com/flycran/swan-lake/actions/workflows/ci.yml/badge.svg?branch=main)

</div>

蓝湖 (Lanhu) 产品工具 MCP server，TypeScript 实现。

通过 [MCP](https://modelcontextprotocol.io/) 让 Agent 像团队成员一样使用蓝湖：找到团队和项目、读 PRD 与 Axure 原型、看总看板的分区和评论、读取设计图的结构与样式、生成 HTML / CSS / Tailwind 代码、导出切图、对比实现效果。让 Agent 在动手写代码之前，先看懂产品和设计。

> 本项目将持续更新维护。欢迎[报告问题](https://github.com/flycran/swan-lake/issues/new?labels=bug)、[提交想法](https://github.com/flycran/swan-lake/issues/new?labels=enhancement)、[参与贡献](CONTRIBUTING.md)。

> 免责声明：本项目与蓝湖官方无关联；使用者需自行确认账号权限与蓝湖服务条款。

## 🤝帮我接入

把下面这句发给 AI 客户端：

```text
帮我接入 [Swan Lake](github.com/flycran/swan-lake#快速开始)
```

手动配置见 [快速开始](#快速开始)。

## ✨功能一览

| 能力         | 说明                                                                                   |
| ------------ | -------------------------------------------------------------------------------------- |
| 团队与项目   | 列出账号下的团队、团队下的项目、项目里的分组和画板，不需要用户手动找 ID                |
| 总看板       | 按位置整理页面分区、文字卡片、连线和评论，帮助理解产品流程与页面关系                   |
| 产品文档     | 列出 PRD / 原型等文档；Axure 可读页面目录、页面 HTML 或截图；PDF / Office 可下载源文件 |
| 设计图       | 底图 + 带计算样式的虚拟 DOM，可按 `lid` / 名称 / 文本 / 坐标定位图层                   |
| 脚本查询     | 在虚拟 DOM 上执行 JS，筛选、计算、批量读取，不必把整棵图层树塞进上下文                 |
| 资产导出     | 整图、切图（PNG / SVG）、任意图层截图                                                  |
| 设计图转代码 | 将画板生成 HTML + CSS 或 Tailwind 代码（需在蓝湖开启该功能）                           |
| 设计走查     | 设计图与实现截图逐像素对比，给出差异区域和候选图层                                     |

## ✨为什么是 Swan Lake

### 虚拟 DOM，而不是原始 JSON

蓝湖接口返回的是各设计工具的源 JSON，层级、坐标、颜色、字体分散在源格式各自的字段里；要还原 UI，得先把这些字段翻译成渲染语义。Swan Lake 在读取时完成归一化，直接输出带 `style` 样式的类 HTML 节点，AI 按 DOM 树就能理解布局，就和你在蓝湖面板看到的一样。

```xml
<view>
  <text style="font-size: 28px; color: #33333">Swan Lake</text>
</view>
```

### VDOM Runtime：即时计算

Swan Lake 通过 `runDesignRuntime` 在虚拟 DOM 上提供了一个轻量 JS 运行时。运行时不启动浏览器，毫秒级启动。LLM 不必把整棵图层树塞进上下文，而是写一段脚本查询、计算，只读取真正需要的信息。底图默认 1x，目测像素可以直接当作画板坐标。

```js
// 定位图层：完整命中栈、按文本、按图层名、可切图层清单
console.log(document.elementsFromPoint(24, 24));
console.log(document.findByText('设置'));
console.log([...document.querySelectorAll('[name*="设置"]')]);
console.log([...document.querySelectorAll('[slice~="svg"]')]);
```

### 多来源支持

Swan Lake 读取蓝湖的源数据并自行归一化，从设计之初就兼容从任何工具导入蓝湖的设计图。目前 Figma 与 MasterGo 已有完整样本，通过脚本检查保证与蓝湖内核结果严格一致。

### 与蓝湖一致

Swan Lake 会把自身输出与蓝湖标注面板对同一份设计稿的结果逐值比对，并检查蓝湖接口的数据结构有没有变化。发现不一致时，修复方案马上就能落地。详细流程见[蓝湖前端逆向](docs/reverse-runbook.md)。

### 与主流方案的对比

| 项目           | Swan Lake                                         | [dsphper/lanhu-mcp](https://github.com/dsphper/lanhu-mcp) | [MrDgbot/lanhu-mcp](https://github.com/MrDgbot/lanhu-mcp) |
| -------------- | ------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------- |
| 实现           | TypeScript                                        | Python + Playwright                                       | TypeScript                                                |
| 定位           | 蓝湖产品工具：项目、文档、总看板、设计图、转代码  | 需求分析 + 团队知识库                                     | 设计稿转代码                                              |
| 设计数据形态   | 带计算样式的虚拟 DOM                              | 设计总览、局部裁图、HTML+CSS 参考                         | HTML+CSS、Design Tokens、图层树                           |
| 设计图转代码   | ✅ HTML / CSS / Tailwind                          | ✅ DDS Schema 生成 HTML + CSS                             | ✅ DDS Schema 生成 HTML + CSS                             |
| 任意脚本查询   | ✅ `runDesignRuntime`                             | 不支持                                                    | 不支持                                                    |
| 依赖真实浏览器 | 否，可选                                          | 是，需要 Chromium                                         | 否                                                        |
| 产品文档       | ✅ Axure 页面 HTML / 截图；PDF、Office 源文件下载 | Axure 页面文本与截图（不含 PDF / Office）                 | Axure 页面目录、文本和样式提取（不含截图 / PDF / Office） |
| 总看板         | ✅ 分区、文字卡片、连线和评论位置                 | 不支持                                                    | 不支持                                                    |
| 评论           | ✅ 读取评论正文、位置和回复                       | 仅显示是否有评论                                          | 仅显示是否有评论                                          |

以上对比依据各项目公开文档和源码整理，能力范围以其最新说明为准。

「评论」指蓝湖画板评论；dsphper 的团队留言板是它自己实现的本地留言，不是蓝湖评论。

## 👥多项目、多团队和多账户

Swan Lake 内置项目和团队查询能力，需要的时候 Agent 可以自主定位到具体项目。

为了安全性考虑，Swan Lake 不支持工具层传入 Cookie。如果需要多账户支持，有两种方案：

1. 项目级 MCP Config（推荐）：在项目根目录创建 `.mcp.json` 文件（具体支持查阅你所使用的 Agent），配置独立的账户（注意[安全性](#安全提示)）。
2. 多 MCP name：用多个 name 分别为不同的账户设置独立的 MCP 配置。

部分 Agent 会用 MCP `initialize` 响应里的 `serverInfo.name`（而不是配置里的实例名）给工具加命名空间。默认名称是 `swan-lake`，同时启动多个实例时可用 `SWAN_LAKE_SERVER_NAME` 为每个实例指定不同名称：

```json
{
  "mcpServers": {
    "swan-lake-account-a": {
      "command": "npx",
      "args": ["-y", "@swan-lake/mcp@latest"],
      "env": {
        "LANHU_COOKIE": "<account-a-cookie>",
        "SWAN_LAKE_SERVER_NAME": "swan-lake-account-a"
      }
    }
  }
}
```

用 Claude Code 注册时，用 `-e SWAN_LAKE_SERVER_NAME=swan-lake-account-a` 传入即可。不配置时保持默认名称 `swan-lake`。

## 📋要求

- 使用：Node.js 20+
- 开发与发布：Bun 1.4.2+
- 浏览器：可选。产品文档的页面截图需要 Chromium，推荐 `npx playwright-core install chromium`；不安装也能使用其它功能

默认只用 Playwright 管理的 Chromium，不会自动探测系统里的浏览器。已经装了 Chrome / Edge，也可以通过环境变量指定，任选一个：

| 变量                           | 说明                                                   |
| ------------------------------ | ------------------------------------------------------ |
| `SWAN_LAKE_BROWSER_EXECUTABLE` | 浏览器可执行文件路径                                   |
| `SWAN_LAKE_BROWSER_CHANNEL`    | Playwright `channel` 值，原样透传给 Playwright         |
| `SWAN_LAKE_BROWSER_CDP`        | 已开启调试端口的浏览器地址，如 `http://127.0.0.1:9222` |

同时设置多个会报配置冲突。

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

### 3. 开始使用

直接把蓝湖链接发给 Agent，或者用自然语言描述需求即可：

- 「看一下这个项目的总看板，告诉我登录流程涉及哪些页面」
- 「把这个画板的首页还原成 React 组件」
- 「把这个画板生成 HTML 和 Tailwind 代码」
- 「这是实现截图，和设计稿对比一下哪里不一致」
- 「读一下这个 Axure 文档的注册页，总结校验规则」

Agent 会根据任务自行选择工具。蓝湖 URL 里的 `pid` / `project_id` / `image_id` / `tid` / `team_id` 都可以直接使用，没有 ID 时 Agent 会先列团队和项目再向你确认。

## 🧰工具

<table>
  <thead>
    <tr>
      <th>分类</th>
      <th>工具</th>
      <th>用途</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td rowspan="4">团队与项目</td>
      <td><code>listTeams</code></td>
      <td>列出当前账号加入的全部团队</td>
    </tr>
    <tr>
      <td><code>listTeamProjects</code></td>
      <td>列出指定团队下的全部项目</td>
    </tr>
    <tr>
      <td><code>listProjectSectors</code></td>
      <td>列出项目下的分组</td>
    </tr>
    <tr>
      <td><code>listProjectImages</code></td>
      <td>列出项目下的画板（可按分组过滤、搜索、分页）</td>
    </tr>
    <tr>
      <td rowspan="5">产品资料</td>
      <td><code>getProjectBoardMap</code></td>
      <td>按位置整理页面分区、文字卡片、连线与评论，帮助理解产品流程和页面关系</td>
    </tr>
    <tr>
      <td><code>listProductDocuments</code></td>
      <td>列出项目下的产品文档</td>
    </tr>
    <tr>
      <td><code>getProductDocumentPages</code></td>
      <td>读取 Axure 文档的页面目录</td>
    </tr>
    <tr>
      <td><code>getProductDocumentPage</code></td>
      <td>读取 Axure 单个页面</td>
    </tr>
    <tr>
      <td><code>downloadProductDocuments</code></td>
      <td>下载 PDF / Word / PPT / Excel 源文件</td>
    </tr>
    <tr>
      <td rowspan="6">设计图</td>
      <td><code>getDesignVdom</code></td>
      <td>获取画板底图、虚拟 DOM（HTML）和画板评论</td>
    </tr>
    <tr>
      <td><code>runDesignRuntime</code></td>
      <td>在画板虚拟 DOM 上执行 JS，读取布局与计算样式</td>
    </tr>
    <tr>
      <td><code>downloadDesignImage</code></td>
      <td>下载整张画板原图</td>
    </tr>
    <tr>
      <td><code>downloadDesignSlice</code></td>
      <td>按 <code>lid</code> 导出切图（PNG / SVG）</td>
    </tr>
    <tr>
      <td><code>getDesignNodeImage</code></td>
      <td>按 <code>lid</code> 从底图裁剪截图</td>
    </tr>
    <tr>
      <td><code>generateDesignCode</code></td>
      <td>生成 HTML + CSS 或 Tailwind 代码（需画板开启）</td>
    </tr>
    <tr>
      <td>设计走查</td>
      <td><code>compareDesignImage</code>（实验性）</td>
      <td>设计图与实现截图对比，返回差异区域与候选图层</td>
    </tr>
  </tbody>
</table>

参数和返回值的说明由工具定义直接提供给 Agent，不需要单独查阅。想了解这些工具为什么这样设计，见[工具设计](docs/tools.md)。

## 📤输出说明

- 图片类工具默认直接返回 MCP image 内容，适合 AI 直接查看。
- 代码生成默认返回代码块；传 `textOutput: "file"` 时写入系统临时目录的 `swan-lake/file/` 并返回路径。
- 传 `output: "path"` 时，文件写入系统临时目录的 `swan-lake/file/` 下，并返回绝对路径。
- 画板底图默认 `1x`：像素与画板设计坐标 1:1，目测的像素坐标可以直接当作设计坐标。切图与节点截图默认 `2x`。

## 🔒安全提示

`LANHU_COOKIE` 等同于蓝湖账号的登录凭证：

- 只通过环境变量或密钥管理工具注入，不要写入仓库、日志或共享配置。
- 不要把带真实 Cookie 的 MCP 配置提交到版本库。
- 怀疑泄露时，在蓝湖退出登录使旧会话失效，并重新获取 Cookie。

## 📚深入文档

- [工具设计](docs/tools.md)：工具分层、虚拟 DOM、运行时和输出约定的设计取舍
- [蓝湖前端逆向](docs/reverse-runbook.md)：与蓝湖官方转换器对拍、接口契约检测
- [标注文本对比](docs/design-compare.md)：与蓝湖标注面板的本地校验脚本
- [LLM 自动获取 Cookie 指南](docs/llm-cookie.md)
- [贡献指南](CONTRIBUTING.md)

## 📄License

[MIT](LICENSE)
