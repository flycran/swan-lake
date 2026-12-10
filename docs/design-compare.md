# 标注文本对比

低频本地校验脚本：指定一个在线画板，打开蓝湖标注页读取官方结果，再与本项目虚拟 DOM 输出比较。

目标默认读取环境变量：

```bash
export CONTRACT_CHECK_PROJECT_ID=<projectId>
export CONTRACT_CHECK_IMAGE_ID=<imageId>
bun run compare:design

# 两个位置参数可临时覆盖环境变量
bun run compare:design <projectId> <imageId>

# 登录过期时强制有头模式重新登录
bun run compare:design --headed
```

默认无头运行；没有登录 profile 时自动打开 Playwright Chromium 完成首次登录。
登录态保存在 `.playwright-mcp/design-compare-profile`（已 gitignore）。登录过期时加 `--headed` 重新登录。

对比按官方面板文本原样进行：

- 两侧代码先经 CSS formatter 归一化并按声明排序，只忽略纯格式与行序差异
- 图层名、位置、大小、归一化后的代码逐项比较
- 不做本地设计源加载或录制回放
- 只取虚拟 DOM 的 `view` 层节点；`text` 只是富文本内容节点，不参与
- 官方代码块不含定位，`position` / `transform` 由「位置」对比覆盖

存在差异时脚本退出码为 1，并把差异打印到终端。标注面板需处于 **Web px @1x**。
