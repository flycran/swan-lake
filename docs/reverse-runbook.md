# 蓝湖前端逆向流水线

把蓝湖 Web 前端的 d2c 转换器当作黑盒基线，与自研转换器逐值对拍，并在蓝湖发版后检测语义漂移。

工具链依赖 **bun**（脚本与黑盒加载均在其下运行）。

## 目录约定

| 路径                            | 入库 | 内容                                       |
| ------------------------------- | ---- | ------------------------------------------ |
| `scripts/reverse/`              | ✅   | 流水线脚本（下载→解包→定位→兼容加载→差分） |
| `docs/reverse-runbook.md`       | ✅   | 本文档                                     |
| `.reverse/bundle/`              |      | 蓝湖 chunk 原文（编译产物，禁止入库）      |
| `.reverse/wakaru/d2c/`          |      | d2c 链路解包产物                           |
| `.reverse/wakaru/inspect/`      |      | inspect 标注模块解包产物（人工分析用）     |
| `scripts/reverse/fixtures.json` | ✅   | 样本清单（仓库路径，不含内容）             |
| `.reverse/chunks.json`          |      | chunk 文件名发现缓存                       |

## 命令

```bash
bun run reverse:diff                        # 对拍：黑盒现跑基准，与自研转换器逐值比较
bun run reverse:prepare --target d2c        # 构建 d2c 黑盒产物
bun run reverse:prepare --target inspect    # 解包 inspect 模块，供人工分析
```

`reverse:diff` 发现黑盒产物缺失时会自动按 d2c 路径构建，日常无需先执行 `prepare`。

## 样本

- 清单在 `scripts/reverse/fixtures.json`，只存仓库路径，样本本体在 `mocks/`。
- **只允许使用入库样本**。蓝湖线上直链指向企业生产设计数据且免认证可下载——禁止把生产数据的 URL 或内容写入仓库、fixtures 清单或测试。

## 蓝湖发版后

```bash
bun run reverse:prepare --target d2c --force   # 重新发现 chunk 并解包
bun run reverse:diff                           # 确认语义是否漂移
```

chunk 文件名带内容 hash，发现与下载自动完成，无需手改常量。

## 定时漂移探测（contract-check）

`.github/workflows/contract-check.yml` 的 `converter-drift` job 每日执行一次 `reverse:diff`，无需 secret。

**失败含义是"蓝湖改了转换语义"**，不是本仓库代码有 bug：需要按新黑盒重新移植 `src/lanhu/design-convert.ts`，再以 `reverse:diff` 验证。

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

- **黑盒加载依赖 bun**：兼容层不兼容 Node 执行。
- **Wakaru 版本固定**：版本见 `lib.ts` 的 `WAKARU_VERSION`；升级后需重新解包并对拍。
- **转换器定位**：目标模块按特征定位，特征消失时直接抛错，不会静默取错模块。
- **少模块解包报错**：Wakaru 对无法安全拆分的模块非零退出属预期，其余产物有效，流水线按产物数量容错放行。
- **范围**：只覆盖转换器语义，不覆盖标注页渲染。
