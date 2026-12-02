# 蓝湖前端逆向流水线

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
bun run reverse:diff                        # 对拍：原始 chunk 精准加载基准，与自研转换器逐值比较
bun run reverse:prepare --target d2c        # 解包 d2c 模块，供阅读源码
bun run reverse:prepare --target inspect    # 解包 inspect 模块，供阅读源码
```

`reverse:diff` 只依赖 `.reverse/bundle/`：chunk 缺失时自动发现并下载，不需要先执行 `prepare`。
`prepare` 的产物仅供阅读，diff 不读取。

## 样本

- 清单在 `scripts/reverse/fixtures.json`，只存仓库路径，样本本体在 `mocks/`。
- **只允许使用入库样本**。蓝湖线上直链指向企业生产设计数据且免认证可下载——禁止把生产数据的 URL 或内容写入仓库、fixtures 清单或测试。

## 蓝湖发版后

```bash
bun run reverse:diff                           # 确认语义是否漂移（自动发现新 chunk）
bun run reverse:prepare --target d2c --force   # 需要阅读新代码时再解包
```

chunk 文件名带内容 hash，发现与下载自动完成，无需手改常量。

## 手动漂移探测（contract-check）

`.github/workflows/contract-check.yml` 由 `workflow_dispatch` 手动触发，包含两个互相独立的 job。

### API 契约探测（check）

`bun run check:api-contract` 直接执行 `scripts/api-contract/check-contract.ts` 里的 calls 列表。每个 call 都是一个 SDK 函数，返回 `RequestResult`；包装层从 `result.request.url` / `result.request.method` 现场到 `lanhu-api-reverse.openapi.json` 查对应的 200 `application/json` schema，用 ajv 校验 `unwrap(result)` 返回的完整封套。

- 每个接口独立探测，不读取其它接口的响应；所有必选参数都由环境变量提供，缺任意一个直接退出。
- 逐条打印 `[通过]` / `[失败]`；单项失败不中断后续接口，全部跑完后有失败则退出码为 1。
- 认证沿用现有 SDK/client 与 `LANHU_COOKIE`。
- `fetchDesignJson` 使用动态签名 URL，不放进 calls 列表，因此不参与漂移检测。

需要配置的 secrets / 变量：

| 名称                        | 必需 | 用途                                                |
| --------------------------- | ---- | --------------------------------------------------- |
| `LANHU_COOKIE`              | ✅   | 已登录会话的完整 Cookie                             |
| `CONTRACT_CHECK_PROJECT_ID` | ✅   | 探测用蓝湖项目 id                                   |
| `CONTRACT_CHECK_IMAGE_ID`   | ✅   | `GET /api/project/image` 的必填参数                 |
| `CONTRACT_CHECK_TEAM_ID`    | ✅   | `GET /api/project/product_documents` 的必填参数     |
| `CONTRACT_CHECK_VERSION_ID` | ✅   | `GET /api/dds/image/store_schema_revise` 的必填参数 |

**失败含义是“蓝湖响应结构与契约不符”**。真实漂移时按新响应更新 spec 与生成代码，而不是放宽校验。新增接口时，在 `check-contract.ts` 的 calls 列表加一行 SDK 调用即可。

### 转换器语义探测（converter-drift）

`.github/workflows/contract-check.yml` 的 `converter-drift` job 手动触发时执行一次 `reverse:diff`，无需 secret。
该 job 不再需要 Wakaru：只下载 chunk，在内存中加载转换器。

**失败含义是"蓝湖改了转换语义"**，不是本仓库代码有 bug：需要按新行为适配 `src/lanhu/design/convert.ts`，再以 `reverse:diff` 完成兼容性验证。

## 对拍范围

| 源格式      | kind                | 样本         | 状态                                      |
| ----------- | ------------------- | ------------ | ----------------------------------------- |
| Figma       | d2c-figma           | 1 个入库样本 | ✅ 对拍通过                               |
| MasterGo    | d2c-master          | 1 个入库样本 | ✅ 对拍通过                               |
| Photoshop   | d2c-ps / d2c-ps-uxp | 无           | 未验证（无黑盒样本）                      |
| Adobe XD    | d2c-xd              | 无           | 未验证（无黑盒样本）                      |
| Sketch 上传 | 无标记（直通）      | 无           | 无转换；上传入口仅 Mac 插件，无黑盒可对拍 |

对拍是**包含校验**：黑盒输出的字段必须逐值相等，自研输出允许携带额外补全字段（判定逻辑见 `scripts/reverse/lib.ts` 的 `deepDiff`）。

## 已知约束

- **格式假设**：依赖 manifest 提供 runtime、chunk 走 `webpackJsonp.push`。蓝湖升级打包器时
  只需适配这处引导协议，webpack 语义由官方 runtime 承担。
- **转换器定位**：目标模块按 `"d2c-figma"` + `"sketchPlugin"` 特征定位，特征消失时直接抛错，
  不会静默取错模块；导出函数按行为识别（试调用产出含 `info` 数组的对象），不依赖压缩名。
- **Wakaru 版本固定**：仅解包阅读时使用，版本见 `lib.ts` 的 `WAKARU_VERSION`。
- **少模块解包报错**：Wakaru 对无法安全拆分的模块非零退出属预期，其余产物有效，流水线按产物数量容错放行。
- **范围**：diff 只覆盖转换器语义；标注页（inspect）只解包供阅读，没有对拍基准。
