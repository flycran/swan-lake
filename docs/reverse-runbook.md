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

`bun run check:api-contract` 读取仓库根目录的 `lanhu-api-reverse.openapi.json`，**自动枚举**其中所有 path + method（只取有 200 `application/json` 响应 schema 的 operation），逐个串行发起真实请求，并用 ajv 按各自 schema 校验响应。

- 接口清单完全来自 spec，没有手工维护的注册表。spec 新增接口但没补探测实现时，结果里会出现 `[未覆盖]`，运行以非零退出码失败，不会静默漏掉。
- 探测参数从 `CONTRACT_CHECK_PROJECT_ID` 出发：`image_id` 从 `GET /api/project/images` 的 `data.images[].id` 派生，`version_id` 从 `GET /api/project/image` 的 `result.versions[].id`（回退 `multi_info.images[].latest_version`）派生，设计源 JSON 直接使用 `versions[].json_url` 的动态签名 URL。
- 单项失败不中断其余接口；无法探测的接口输出 `[跳过]` 与原因，运行结束打印「通过 / 失败 / 跳过 / 未覆盖」汇总，并单独列出未覆盖 / 跳过清单。
- 认证沿用现有 SDK/client 与 `LANHU_COOKIE`；缺少 `LANHU_COOKIE` 或 `CONTRACT_CHECK_PROJECT_ID` 时直接报错退出，不伪造结果。

需要配置的 secrets / 变量：

| 名称                        | 必需 | 用途                                                                 |
| --------------------------- | ---- | -------------------------------------------------------------------- |
| `LANHU_COOKIE`              | ✅   | 已登录会话的完整 Cookie                                              |
| `CONTRACT_CHECK_PROJECT_ID` | ✅   | 探测用蓝湖项目 id                                                    |
| `CONTRACT_CHECK_TEAM_ID`    |      | `product_documents` 的 spec 必填参数；无法从其它响应派生，缺省时跳过 |

当前已知的跳过项：

- `GET /api/project/product_documents`：spec 要求必填 `team_id`，未配置 `CONTRACT_CHECK_TEAM_ID` 时显式跳过。
- `GET /api/dds/image/store_schema_revise`：派生到的版本没有 DDS schema 时接口返回业务错误（如「版本数据不存在」），无法观测成功响应，按跳过处理。
- spec 中没有 200 `application/json` 响应 schema 的 operation：按跳过处理并列出原因。

**失败含义是“蓝湖响应结构与契约不符”**。真实漂移时按新响应更新 spec 与生成代码，而不是放宽校验。新增接口的探测实现写在 `scripts/api-contract/probes.ts`，键为 spec 的 `operationId`；枚举、跳过分类、schema pointer 解析等逻辑有离线单元测试（`bun run test`），不依赖真实 Cookie。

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
