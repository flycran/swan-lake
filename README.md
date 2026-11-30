# Swan Lake

[![npm version](https://img.shields.io/npm/v/@swan-lake/mcp.svg)](https://www.npmjs.com/package/@swan-lake/mcp)
[![ci](https://github.com/flycran/swan-lake/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/flycran/swan-lake/actions/workflows/ci.yml)

蓝湖 (Lanhu) 设计图 MCP server，TypeScript 实现。

它把蓝湖项目里的设计数据暴露给支持 [Model Context Protocol](https://modelcontextprotocol.io/) 的 AI 客户端：列出分组与画板、读取设计图底图与虚拟 DOM、执行脚本查询布局和样式、导出整图 / 切图 / 任意图层截图。适合设计还原、设计走查和设计稿转代码等场景。

> 维护承诺：在出现可靠的替代方案（例如官方 MCP）之前，本项目会持续维护。欢迎[报告问题](https://github.com/flycran/swan-lake/issues/new?labels=bug)、[提交想法](https://github.com/flycran/swan-lake/issues/new?labels=enhancement)、[参与贡献](https://github.com/flycran/swan-lake/pulls)。

> 非官方项目，与蓝湖官方无关联；使用者需自行确认账号权限与蓝湖服务条款。

## 快速使用

```json
"swan-lake": {
  "command": "npx",
  "args": ["-y", "@swan-lake/mcp"],
  "env": {
    "LANHU_COOKIE": "<your-cookie>"
  }
}
```

## 为什么是 Swan Lake

### 虚拟 DOM，而不是原始 JSON

蓝湖接口返回的是各设计工具的源 JSON，层级、坐标、颜色、字体分散在源格式各自的字段里；要还原 UI，得先把这些字段翻译成渲染语义。Swan Lake 在读取时完成归一化，直接输出带计算样式的 HTML 虚拟 DOM，结构与最终渲染一致，AI 按 DOM 树就能理解布局。坐标、行高、颜色都已换算为最终渲染值，元素上的 `lid` 用于后续定位与切图。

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

| 项目             | Swan Lake                         | [dsphper/lanhu-mcp](https://github.com/dsphper/lanhu-mcp) | [MrDgbot/lanhu-mcp](https://github.com/MrDgbot/lanhu-mcp) |
| ---------------- | --------------------------------- | --------------------------------------------------------- | --------------------------------------------------------- |
| 实现             | TypeScript                        | Python + Playwright                                       | TypeScript                                                |
| 设计数据形态     | 带计算样式的虚拟 DOM              | 设计总览、局部裁图、HTML+CSS 参考                         | HTML+CSS、Design Tokens、图层树                           |
| 任意脚本查询     | ✅ `runDesignRuntime`             | —                                                         | —                                                         |
| 依赖真实浏览器   | 否，linkedom 虚拟 DOM             | 是，需要 Chromium                                         | 否                                                        |
| 设计图与截图对比 | ✅ `compareDesignImage`（实验性） | —                                                         | —                                                         |
| 主要定位         | 设计数据读取、还原与走查          | 需求分析 + 团队知识库                                     | 设计稿转代码                                              |

以上对比依据各项目公开文档整理，能力范围以其最新说明为准。Swan Lake 的取舍是把设计数据以最接近渲染的形式交给 AI，而不是预先写死分析结果——需要什么就查什么，查询方式不受工具预设限制。

## 可靠性是怎么保证的

Swan Lake 返回的虚拟 DOM（一份带样式、可直接查询的页面结构），并不是蓝湖接口直接返回的。蓝湖接口只给设计源数据，把 Figma、MasterGo 等来源转换成网页能用的格式，是蓝湖网页端做的事；Swan Lake 要在 Node 里直接得到结果、不依赖浏览器，所以需要自己实现这段转换。负责这段转换的代码就是「转换器」。

**转换器是独立实现的。** 它用 TypeScript 编写，带完整类型；Swan Lake 的产品代码不包含蓝湖的代码。为了确认结果和蓝湖一致，项目会在独立的测试环境里做「行为级对拍」：把蓝湖网页端的转换代码放进 Node（不用浏览器），让它和 Swan Lake 的转换器跑同一份样本，把输出逐值比较——蓝湖输出的字段名和值必须一致，Swan Lake 可以额外补充字段。对拍只看输入和最终结果，不比较内部代码，也不是移植或改写蓝湖的代码。蓝湖的转换代码只在这个对照环境里使用，不会进入产品，正常使用时也不会下载或执行。

蓝湖的接口和转换规则会随版本变化，所以「现在能用」并不等于「以后一直一样」。Swan Lake 用两条漂移检测（确认蓝湖那边有没有悄悄变化）尽早发现：

- **接口有没有变（API 契约）**：请求蓝湖接口，把真实返回的字段和类型，与源码仓库里维护的接口约定文件 `lanhu-api-reverse.openapi.json` 对照，检查 Swan Lake 依赖的字段是否还在、类型是否没变。这个文件只用于检测，不是蓝湖官方发布的规范，也不需要使用者配置。
- **转换结果有没有变（转换语义）**：用同一份样本重新跑上面的对拍，比较转换这一步的输出（虚拟 DOM 就由它生成），检查颜色、坐标、字号、图层顺序等是否仍和蓝湖一致。目前只有 Figma、MasterGo 各一份设计源文件，没覆盖到的特性仍可能漏检；用 Photoshop、Adobe XD 等来源时，建议先拿稿子对照蓝湖网页确认结果。

**检测失败常见的原因是「蓝湖那边变了」**，但也可能是样本或检测环境的问题。维护者会先确认原因；如果是蓝湖改了行为，就按新行为调整 Swan Lake，再跑一次检测做兼容性验证。普通使用者不需要运行这些检测；如果发现结果和蓝湖不一致，可以带上复现方式提 issue。检测通过只说明当前样本下行为一致，不构成对蓝湖未来版本的保证。

**你的设计数据不会进入检测流程。** 检测只用源码仓库里的样本，不会拿你的设计稿去做对拍；生产设计数据不会写进仓库或测试，检测时下载的蓝湖网页文件和临时产物也不会提交。Swan Lake 自身只访问蓝湖，不会把设计数据发给其他服务。

## 要求

- 使用：Node.js 20+
- 开发与发布：Bun 1.4.2（见 `packageManager`）

## 快速开始

### 1. 获取蓝湖 Cookie

`LANHU_COOKIE` 是蓝湖 Web 端的登录态 Cookie：

1. 浏览器登录 <https://lanhuapp.com/web/>。
2. 打开开发者工具 → Network，任选一个发往 `lanhuapp.com` 的请求。
3. 复制 Request Headers 中的完整 `Cookie` 值。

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

## 工具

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

## 输出说明

- 图片类工具默认直接返回 MCP image 内容，适合 AI 直接查看。
- 传 `output: "path"` 时，文件写入系统临时目录的 `swan-lake/` 命名空间，并返回绝对路径。文件名会做安全清洗并附加哈希，避免撞名。
- `scale` 默认 `2`（蓝湖接口原图即设计标注的 2x）；传 `1` 会重采样为一半尺寸。
- 批量切图 / 截图时，单个图层失败不会影响其他图层，失败项以文本列出。

详细行为与参数默认值以 [工具参考](https://github.com/flycran/swan-lake/blob/main/docs/tools.md) 为准。

## 安全提示

`LANHU_COOKIE` 等同于蓝湖账号的登录凭证：

- 只通过环境变量或密钥管理工具注入，不要写入仓库、日志或共享配置。
- 不要把带真实 Cookie 的 MCP 配置提交到版本库。
- 怀疑泄露时，在蓝湖退出登录使旧会话失效，并重新获取 Cookie。

## 开发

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

## 发布

推送到 `v*` tag 会触发 `.github/workflows/release.yml`：完整校验后通过 npm Trusted Publishing（OIDC，无需 `NPM_TOKEN`）发布，并创建 GitHub Release。

首次发布需要先完成一次 bootstrap 创建 npm 包并配置 Trusted Publishing，详见 [发布流程](https://github.com/flycran/swan-lake/blob/main/docs/release.md)。

## 深入文档

- [工具参考](https://github.com/flycran/swan-lake/blob/main/docs/tools.md)
- [发布流程](https://github.com/flycran/swan-lake/blob/main/docs/release.md)
- [蓝湖前端逆向差分流水线](https://github.com/flycran/swan-lake/blob/main/docs/reverse-runbook.md)
- [标注文本对比脚本](https://github.com/flycran/swan-lake/blob/main/scripts/design-compare/README.md)

## License

[MIT](https://github.com/flycran/swan-lake/blob/main/LICENSE)
