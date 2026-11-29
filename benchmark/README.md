# swan-lake benchmark

衡量不同 MCP 方案的信息形态，对 agent 还原真实 UI 的友好程度。

基准与样本解耦：**样本 = 一个蓝湖项目链接 + 任务提示词 + 可选的起始模板**。页面由 agent 自行决定，样本里不列举页面路径。

## 样本

`config/sample.json` 是单个对象，不再支持多样本数组：

```json
{
  "id": "example",
  "design": "https://lanhuapp.com/web/#/item/project/stage?pid=<project-id>",
  "promptFile": "example.md",
  "pages": ["画板名称 1", "画板名称 2"],
  "template": "https://github.com/<org>/<template-repo>",
  "templateRef": "main"
}
```

- `design`：项目链接，只含 `pid`。基准据此列出项目下的画板。
- `promptFile`：相对 `prompts/samples/` 的任务提示词；也可以改用内联 `prompt`，两者只能提供一个。
- `pages`：只跑这些画板（按名称匹配）。缺省时跑项目下全部画板。
- `template`：起始项目仓库；当前流程要求在启动 dev 服务前就存在 `package.json`。

## 运行模型

一次批次由 `docker compose` 统一编排：

- **一个对照组 = 一个容器 + 一个独立挂载目录**，容器只挂载自己的 `results/<runId>/`。
- 容器内 dev 端口固定为 `5173`，不发布到宿主机；组与裁判在同一个 compose 网络里，裁判通过容器 IP（`http://<gN 的容器 IP>:5173`）访问对应组，端口不冲突。用 IP 而不是 `gN` 服务名，是因为 Vite 默认拒绝非 localhost/IP 的 Host（403）。
- **单组裁判独立运行**：只读挂载所有对照组的 run 目录和全部参考图；每个组启动一个全新的 `claude -p` 会话，互相并行。裁判先读该组源码定位路由与启动方式，再逐页渲染验证；每组输出结构化评分（`judge.json`）和一份语义化评价文档（`judge-report.md`）。
- **dev 日志留档**：dev 输出写到 `results/<runId>/.bench/dev.log`；就绪失败时连同最后一次探测的状态码与响应体一起写进错误，并进入裁判输入。
- **失败组也出结论**：install / dev / agent 失败不会跳过裁判。没有可渲染页面时 `pages` 为空、`failure` 记录原因，该组裁判总分记 0，报告同时给出失败原因与源码完成度。
- **执行轨迹参与评分**：agent 用 `stream-json` 运行，runner 汇总轮数、token、工具调用与失败，写入 `execution.json`；裁判读取摘要和原始轨迹，单独给出执行过程分。
- **方案定位进入总裁判**：`providers.json` 的 `description` 会写进总裁判输入，帮助它把差异归因到方案本身，而不是随机波动。
- **总裁判在独立容器和独立网络里**：只挂载 `/chief` 数据目录，不挂载对照组目录、截图或参考图。它读取单组裁判的评分、问题列表、语义化评价文档与执行指标，输出跨方案报告。
- 依赖安装、dev 服务、agent、截图全部在容器内完成，不在宿主机执行 install / build，也不需要从容器里拷出 `dist`。
- agent 直接使用容器内的 dev 服务自检，不再构建生产产物。

容器需要能访问 `ANTHROPIC_BASE_URL`；如果该地址只监听宿主回环，需要改成容器可达的地址。

## 接入已运行的 HTTP MCP

`providers.json` 支持 Claude Agent SDK 的 `McpServerConfig`，HTTP 服务直接写 `type: "http"`：

```json
{
  "id": "lanhu-mcp",
  "description": "dsphper/lanhu-mcp：通过已运行的 HTTP MCP 服务提供蓝湖设计信息",
  "mcp": {
    "type": "http",
    "url": "http://host.docker.internal:8000/mcp"
  }
}
```

对 `dsphper/lanhu-mcp`：

- 容器 `lanhu_mcp_service` 已把 `8000` 发布到宿主机
- 基准对照组容器带 `host.docker.internal:host-gateway`，可直接访问宿主端口
- MCP 端点是 `/mcp`（FastMCP `transport="http"`）

MCP 服务若换了端口或地址，只改 `url` 即可。

## 流程

1. 基准用 `listProjectImages` 列出画板，为每页下载参考图到 `.cache/references/`。参考图只用于评分。
2. 每个对照组容器内执行 `install` → 启动 dev 服务 → 等待可访问。
3. agent 在 `/workspace/project` 内实现页面，自行决定页面路由；不需要输出页面清单。
4. agent 的执行轨迹被解析为 `execution.json`：轮数、token、工具调用次数、失败调用与轨迹摘要。
5. 各组裁判先读 `/groups/<runId>/project` 源码，自行确定入口、路由与技术栈，列出候选路由，再逐页打开、截图、用 `bench-compare` 与所有画板做 SSIM 匹配，然后按四个维度评分。
6. 裁判同时阅读执行摘要、原始轨迹与 dev 日志，给出独立的执行过程分；输出结构化评分与语义化评价文档，缺失画板记录在 `missingArtboards`。
7. 所有组评分完成后，总裁判读取各组评价文档、页面评分、执行指标与过程分，输出对比报告。
8. 覆盖度 = 裁判匹配到的画板数 / 项目设计页面数。
9. 运行失败（install / dev / agent 异常）同样进入裁判：读源码、运行错误与 dev 日志；页面无法渲染时不产出截图，`failure` 记录原因，该组总分记 0。

## 提示词

提示词独立成 Markdown 文件维护：

```
prompts/
  agent.md           agent 框架提示词（环境、时间、交付、自检）
  judge.md           单组裁判提示词（评分维度、纪律、JSON 与评价文档）
  chief.md           总裁判提示词（对比维度、报告结构）
  samples/           每个样本的任务提示词
```

模板变量使用 `{{name}}`，缺失变量会直接报错，避免提示词静默残缺。

`bench-time` 会在容器内打印剩余时间；`BENCH_DEADLINE` 由 runner 注入，agent 提示词里同时写入时间上限与截止时间。

## 评价口径

- **页面 SSIM**：截图与匹配到的设计图做整图比较，同时给出 8×8 分块最差与颜色相似度。
- **裁判评分**：layout / visual / content / completeness 各 0–10，总分为四维均值换算到 0–100。
- **源码输入**：裁判只读挂载该组源码，用于定位页面路由、确认启动方式与解释失败原因；视觉分仍只来自截图，不因框架或实现风格加减分。
- **运行失败**：失败组也给出裁判结论——没有可渲染页面记 0 分，`failure` 说明原因；报告不再落到“未启用裁判评分”。
- **执行过程分**：裁判结合 `execution.json` 与 `agent-stream.jsonl`，对工具失败、绕路、无效重试与 token/轮次消耗单独打 0–10 分。
- **总裁判报告**：只基于单组裁判的评价文档、页面评分、执行指标与过程分做横向对比；不接触页面和截图，避免二次视觉判断引入偏差。
- **覆盖度**：裁判实际匹配到的画板数 / 项目设计页面数。

基准脚本本身不解析产物源码里的样式：agent 可能把样式写在 CSS Modules、Less、styled-components、Tailwind class 或组件 props 里，脚本没有可靠入口提取，更无法与设计图层对应。裁判读源码只用于路由定位与失败归因，视觉判断仍以截图为准。

## 运行

在仓库根目录执行：

```bash
bun install

# 1. 构建被测 MCP server 产物，再构建统一镜像（agent、裁判、截图共用）
bun run build
docker build -f benchmark/docker/Dockerfile -t swan-lake-bench:dev .

# 2. 配置
cp benchmark/config/sample.example.json benchmark/config/sample.json
cp benchmark/config/providers.example.json benchmark/config/providers.json

# 3. 凭据（runner 透传所有 ANTHROPIC_* 与 LANHU_COOKIE）
export ANTHROPIC_AUTH_TOKEN=...
export ANTHROPIC_BASE_URL=...
export ANTHROPIC_DEFAULT_OPUS_MODEL=...
export ANTHROPIC_DEFAULT_OPUS_MODEL_NAME=...
export LANHU_COOKIE=...

# 4. 跑
bun run bench --concurrency 4
```

常用参数：

| 参数                      | 说明                                       |
| ------------------------- | ------------------------------------------ |
| `--only-provider <id>`    | 只跑指定方案                               |
| `--concurrency <n>`       | 同时运行的对照组数量，默认 4               |
| `--timeout <ms>`          | 单次 agent 超时，默认 900000               |
| `--no-judge`              | 跳过单组裁判与总裁判                       |
| `--judge-model <name>`    | 单组裁判模型；缺省读取 `BENCH_JUDGE_MODEL` |
| `--judge-concurrency <n>` | 单组裁判并行数量，0 表示全部并行           |
| `--chief-model <name>`    | 总裁判模型；缺省读取 `BENCH_CHIEF_MODEL`   |
| `--keep`                  | 保留 compose 容器排查                      |

结果在 `results/<provider>/`：`project/`、`.bench/dev.log`、`agent.json`、`agent-stream.jsonl`、`execution.json`、`page-*.png`（裁判截图）、`result.json`、`judge.json`、`judge-report.md`。汇总在 `results/report.md`；总裁判的原始报告另存为 `results/chief-report.md`。

流程分三个阶段：所有组的 agent 跑完后，容器保持运行；单组裁判并行评分；最后由总裁判汇总。裁判和总裁判都在独立容器里运行，不依赖 agent 进程。

## 模板约定

模板根目录的 `bench.config.json` 可以覆盖安装与启动命令：

```json
{
  "install": "bun install",
  "dev": "bun run dev -- --host 0.0.0.0 --port $PORT"
}
```

- `$PORT` 由 compose 注入，固定为 `5173`；dev 服务必须监听 `0.0.0.0`，否则裁判容器访问不到。
- dev 服务会由 runner 启动，agent 不应停止、重启或改端口。
- 模板必须包含 `package.json`。

## 目录

```
benchmark/
  prompts/                 agent / 裁判 / 样本提示词
  src/types.ts             样本、页面、指标、裁判与运行结果
  src/prompts.ts           提示词渲染
  src/sample.ts            单样本加载、画板与参考图
  src/metrics/pixel.ts     SSIM / 分块 / 颜色 / 差异像素
  src/judge/               单组裁判、总裁判与评分
  src/report/aggregate.ts  汇总表与裁判评语
  src/runner/compose.ts    compose 编排与容器内执行
  src/runner/execution.ts  stream-json 轨迹汇总
  src/runner/run.ts        批次编排与并行调度
  src/util/                并发控制与路径工具
  docker/                  统一镜像、裁判工具（截图/对比/等待/剩余时间）
  config/                  样本与方案配置示例
```
