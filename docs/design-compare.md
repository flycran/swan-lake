# 标注文本对比

本地校验脚本：逐个点击蓝湖标注页的图层，读取右侧面板的「位置 / 大小 / 代码」文本，与引擎虚拟 DOM 的输出做纯文本对比。

## 为什么不能进 CI

官方标注页需要登录态，且依赖真实浏览器点击。脚本按需本地执行，不接入 CI。

## 用法

```bash
# 首次：打开浏览器，手动登录蓝湖，脚本会自动继续并保存登录态
bun run compare:design --headed

# 之后：复用已保存的登录态，无头执行
bun run compare:design

# 离线回放：复用已录制的官方文本，不开浏览器，也不重写录制源
bun run compare:design --source <设计源.json> --kind d2c-master --official <official.json>

# 用本地设计源 JSON，跳过接口拉取
bun run compare:design --source mocks/figma_json.json --kind d2c-figma
```

登录态保存在 `.playwright-mcp/design-compare-state.json`（已 gitignore）。

## 参数

| 参数         | 说明                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------ |
| `--project`  | 项目 id，默认 `CONTRACT_CHECK_PROJECT_ID`                                                  |
| `--image`    | 画板 id，默认 `CONTRACT_CHECK_IMAGE_ID`                                                    |
| `--source`   | 本地设计源 JSON；不传则走 `getDesignImageInfo` 接口                                        |
| `--kind`     | 源类型，`--source` 时必填：`d2c-figma` / `d2c-master` / `d2c-ps` / `d2c-ps-uxp` / `d2c-xd` |
| `--official` | 已录制的 `official.json`；传入则跳过浏览器采集                                             |
| `--state`    | 登录态文件路径                                                                             |
| `--out`      | 报告输出目录，默认 `.playwright-mcp/design-compare`                                        |
| `--headed`   | 有头运行（首次登录用）                                                                     |

只有同时给出 `--source`、`--kind`、`--official` 时才完全离线；其余情况都需要项目与画板 id。

浏览器默认使用 Playwright 自带 Chromium；首次如提示缺少浏览器，执行 `bunx playwright install chromium`。
需要指定其它浏览器时设置 `CHROME_PATH`。

## 实现

1. 打开标注页，读取画布上的图层命中框 `.layers_item`（`data-id` 与图层序号一致）。
2. 逐个图层：临时把其他命中框设为 `pointer-events: none`，用真实鼠标点击目标中心，
   解决后绘制图层遮挡导致点不中的问题。
3. 点击后读取右侧标注抽屉的：
   - 位置、大小（面板显示文本）
   - 代码块（`.code_box` 的 `innerText`）
4. 引擎侧把设计源经 `convertDesignSource → buildLayerTree → buildVirtualDOM` 建成虚拟 DOM，
   按先序与官方图层一一对应，只读元素的公开面：
   - 位置：`layout` 沿父链累加回画板全局坐标（官方「位置」即画板全局坐标）
   - 大小：`style` 的 `width` / `height`
   - 代码：`getAttribute('style')` 按声明拆行，剔除 `position` / `transform`（官方代码块不输出定位）
5. 两侧声明先经 Biome CSS formatter 归一化（统一函数内空白、十六进制大小写、逗号后空白等纯格式差异），
   再按行排序后拼接比较，行序与格式均不干扰判断。
6. 图层名比较前裁掉首尾空白：官方面板读取时已 `trim`，引擎保留设计源原名。

## 源类型分流

在线拉取时按 `json_url` 文件名分流（`resolveSourceKind`，与蓝湖前端一致）。本地设计源没有 `json_url`，
必须用 `--kind` 显式指定：Figma 与 MasterGo 链路的转换结果并不相同（例如字重输出 `bold` 还是 `700`），
分错会把引擎正常的输出报成差异。

富文本节点在官方只有一个元素级代码块，各段的样式只是面板里的信息条目，不参与代码对比。

## 前提

标注面板需处于 **Web px @1x**（官网设备选择 `Web`、`@1x`）。引擎默认按源尺寸输出 px，
其它单位/倍率下文本必然不同。

## 输出

- `official.json`：官方逐图层原始文本（回放时不重写）
- `report.json`：逐图层对比结果
- `report.md`：人读报告（只列有差异的图层）

脚本在存在差异时以退出码 1 结束。
