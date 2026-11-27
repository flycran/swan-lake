# 标注文本对比

本地校验脚本：逐个点击蓝湖标注页的图层，读取右侧面板的「位置 / 大小 / 代码」文本，与引擎输出做纯文本对比。

## 为什么不能进 CI

官方标注页需要登录态，且依赖真实浏览器点击。脚本按需本地执行，不接入 CI。

## 用法

```bash
# 首次：打开浏览器，手动登录蓝湖，脚本会自动继续并保存登录态
bun run compare:design --headed

# 之后：复用已保存的登录态，无头执行
bun run compare:design

# 用本地设计源 JSON，跳过接口拉取
bun run compare:design --source mocks/figma_json.json
```

登录态保存在 `.playwright-mcp/design-compare-state.json`（已 gitignore）。

## 参数

| 参数        | 说明                                                |
| ----------- | --------------------------------------------------- |
| `--project` | 项目 id，默认 `CONTRACT_CHECK_PROJECT_ID`           |
| `--image`   | 画板 id，默认 `CONTRACT_CHECK_IMAGE_ID`             |
| `--source`  | 本地设计源 JSON；不传则走 `getDesignImageInfo` 接口 |
| `--state`   | 登录态文件路径                                      |
| `--out`     | 报告输出目录，默认 `.playwright-mcp/design-compare` |
| `--headed`  | 有头运行（首次登录用）                              |

浏览器默认使用 Playwright 自带 Chromium；首次如提示缺少浏览器，执行 `bunx playwright install chromium`。
需要指定其它浏览器时设置 `CHROME_PATH`。

## 实现

1. 打开标注页，读取画布上的图层命中框 `.layers_item`（`data-id` 与图层序号一致）。
2. 逐个图层：临时把其他命中框设为 `pointer-events: none`，用真实鼠标点击目标中心，
   解决后绘制图层遮挡导致点不中的问题。
3. 点击后读取右侧标注抽屉的：
   - 位置、大小（面板显示文本）
   - 代码块（`.code_box` 的 `innerText`）
4. 引擎侧用 `convertNodeStyle` 生成 `key: value;` 文本；两边都按行排序后再拼接比较，
   避免行序差异干扰判断。
5. 只做文本对比，不解析 CSS、不归一化颜色；任何字面差异都视为引擎待对齐项。

## 前提

标注面板需处于 **Web px @1x**（官网设备选择 `Web`、`@1x`）。引擎默认按源尺寸输出 px，
其它单位/倍率下文本必然不同。

## 输出

- `official.json`：官方逐图层原始文本
- `report.json`：逐图层对比结果
- `report.md`：人读报告（只列有差异的图层）

脚本在存在差异时以退出码 1 结束。
