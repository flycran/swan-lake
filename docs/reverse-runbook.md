# 蓝湖前端逆向

把蓝湖 Web 前端的 d2c 转换器当作黑盒基线，与自研转换器逐值对拍，并在蓝湖发版后检测语义漂移。转换器是基于黑盒行为独立重写的 TypeScript 实现，对拍只验证行为一致，不涉及代码复用。

工具链依赖 **bun**。

差分基准直接在原始 chunk 上精准加载（复用 manifest 里的官方 webpack runtime），不经过反编译；
Wakaru 解包只用于人工阅读源码，不参与 diff。

## 目录约定

| 路径                            | 入库 | 内容                                            |
| ------------------------------- | ---- | ----------------------------------------------- |
| `scripts/reverse/`              | ✅   | 流水线脚本（下载 → 精准加载/解包 → 差分）       |
| `scripts/reverse/precise/`      | ✅   | 原始 chunk 精准加载（官方 runtime + 定位）      |
| `docs/reverse-runbook.md`       | ✅   | 本文档                                          |
| `.reverse/bundle/`              |      | 蓝湖 chunk 原文（编译产物，禁止入库）           |
| `.reverse/wakaru/d2c/`          |      | d2c 模块解包产物（阅读用，不参与 diff）         |
| `.reverse/wakaru/inspect/`      |      | inspect 标注模块解包产物（阅读用，不参与 diff） |
| `scripts/reverse/fixtures.json` | ✅   | 样本清单（仓库路径，不含内容）                  |
| `.reverse/chunks.json`          |      | chunk 文件名发现缓存                            |

## 命令

```bash
bun run scripts/reverse/prepare.ts --target d2c        # 解包 d2c 模块，供阅读源码
bun run scripts/reverse/prepare.ts --target inspect    # 解包 inspect 模块，供阅读源码
```

## 样本

- 清单在 `scripts/reverse/fixtures.json`，只存仓库路径，样本本体在 `mocks/`。
- **只允许使用入库样本**。蓝湖线上直链指向企业生产设计数据且免认证可下载——禁止把生产数据的 URL 或内容写入仓库、fixtures 清单或测试。

## 蓝湖发版后

```bash
bun run compare:convert                    # 转换器对比
bun run check:contract                     # API 契约检测
```

chunk 文件名带内容 hash，发现与下载自动完成，无需手改常量。

### 转换器对比

`bun run compare:convert` 以蓝湖官方转换器为基准，逐值对比自研转换器的输出。

对拍范围：

| 源格式      | kind                | 样本         | 状态                                      |
| ----------- | ------------------- | ------------ | ----------------------------------------- |
| Figma       | d2c-figma           | 1 个入库样本 | ✅ 对拍通过                               |
| MasterGo    | d2c-master          | 1 个入库样本 | ✅ 对拍通过                               |
| Photoshop   | d2c-ps / d2c-ps-uxp | 无           | 未验证（无黑盒样本）                      |
| Adobe XD    | d2c-xd              | 无           | 未验证（无黑盒样本）                      |
| Sketch 上传 | 无标记（直通）      | 无           | 无转换；上传入口仅 Mac 插件，无黑盒可对拍 |

对拍是**包含校验**：黑盒输出的字段必须逐值相等，自研输出允许携带额外补全字段

### API 契约探测

`bun run check:contract` 直接执行 `scripts/api-contract/check-contract.ts` 里的 calls 列表。每个 call 都是一个 SDK 函数，返回 `RequestResult`；包装层从 `result.request.url` / `result.request.method` 现场到 `lanhu-api-reverse.openapi.json` 查对应的 200 `application/json` schema，用 ajv 校验 `unwrap(result)` 返回的完整封套。

- 每个接口独立探测，不读取其它接口的响应；所有必选参数都由环境变量提供，缺任意一个直接退出。
- 逐条打印 `[通过]` / `[失败]`；单项失败不中断后续接口，全部跑完后有失败则退出码为 1。
- 认证沿用现有 SDK/client 与 `LANHU_COOKIE`。
- `fetchDesignJson` 使用动态签名 URL，不放进 calls 列表，因此不参与漂移检测。

需要配置的 secrets / 变量：

| 名称                        | 用途                                                |
| --------------------------- | --------------------------------------------------- |
| `LANHU_COOKIE`              | 已登录会话的完整 Cookie                             |
| `CONTRACT_CHECK_PROJECT_ID` | 探测用蓝湖项目 id                                   |
| `CONTRACT_CHECK_IMAGE_ID`   | `GET /api/project/image` 的必填参数                 |
| `CONTRACT_CHECK_TEAM_ID`    | `product_documents` 与团队项目列表接口的必填参数    |
| `CONTRACT_CHECK_VERSION_ID` | `GET /api/dds/image/store_schema_revise` 的必填参数 |
