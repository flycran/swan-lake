# 蓝湖设计图源数据格式规则（逆向观察记录）

记录对象：`GET https://lanhuapp.com/api/project/image` 返回的 `versions[].json_url` 所指向的 JSON 文档。
观察来源：项目 `pid=967f02a5-a019-4568-b680-452d4937b611`（Figma 导出链路，`meta.host.name = "figma"`）的真实响应，以及 lanhu-mcp 源码中对这些字段的读取位置。
记录原则：只陈述观察到的结构与取值。每条事实标注证据等级：

- `[实测]` 来自真实网络响应的直接检查
- `[代码]` 来自 lanhu-mcp 源码对该字段的读取逻辑（说明字段被上游产出，但本记录未直接抽样验证取值分布）
- `[单样本]` 仅在一个画板上观察到，推广需再验证

样本画板：

| 简称 | image_id                               | 画布（逻辑） | 节点数       |
| ---- | -------------------------------------- | ------------ | ------------ |
| A    | `d10b6a94-a660-4195-8255-fdaabf873545` | 375 × 1440   | 49           |
| B    | `ab63395a-77b9-4836-b88c-e34332df847b` | 375 × 1440   | 177          |
| C    | `3e62c5a2-872d-4a9c-b94a-89a679a9e395` | 375 × 1368   | 208          |
| D    | `cf434f09-bb48-4567-972a-b9e2cdde2fd8` | 375 × 812    | 53（嵌套树） |

---

## 1. 文档封套

```json
{ "meta": {...}, "assets": [...], "artboard": {...} }
```

- 顶层键为 `meta`、`assets`、`artboard`。`[实测]`（样本 A 完整键集即此三项）
- 文档总体积：样本 A（49 节点）约 81 KB。`[实测]`

### 1.1 `meta`

```json
{
  "device": "Android mdpi",
  "sliceScale": 4,
  "id": "c425a6ee-aa61-74ae-7fd1-f77491d1a6f3",
  "host": { "name": "figma", "version": "1.0.0" },
  "plugin": { "name": "figma", "version": "1.2.24" }
}
```

- `meta.id` 不等于画板的 image_id。`[实测]`（样本 A：meta.id=c425a6ee…，image_id=d10b6a94…）
- `sliceScale` 取值 4。它与引用光栅的实际倍率（见 §6）的关系在上游文档中不存在。`[实测][单样本]`

## 2. `artboard.layers` 数组的结构事实

1. `layers` 是**扁平数组**，包含画板全部后代节点，不嵌套。`[实测]`（样本 B 177 节点全在同一数组）
2. 子节点的数组位置**可以**出现在其父节点之前（legacy Sketch `info[]` 的遗留形态；lanhu-mcp normalize.py 对此有显式处理注释）。`[代码]`
3. 父子关系字段：`parentID` / `parentId`（两种拼写在数据中出现的具体分布 UNVERIFIED，代码同时读取三种拼写：`parentID`、`parentId`、`parent_id`）。`[代码]`
4. 节点身份字段：`id`（或 `objectID` / `do_objectID`，代码三者同读）。`[代码]`
5. **`id` 可重复**：不同节点携带相同 `id` 的情况存在，normalize 层有 `duplicate_node_id` 缺口码及处理路径（用节点源位置哈希生成替代 id）。`[代码]`
6. **`id` 可缺失**：存在无 id 节点，normalize 层有 `missing_node_id` 缺口码。`[代码]`

## 3. 层对象（layer）字段清单

下表为在样本的原始 layer 对象中实际观察到的键。**并非每个节点都有全部键**：样本 A 首节点键集为 `frame, realFrame, opacity, radius, rotation, clipped, style, transform, visible, origin`；文本节点额外含 `text, boundVariables, combinedFrame, isMask, paths, hasExportImage, hasExportDDSImage`。`[实测]`

| 字段                                   | 类型 / 形状                                     | 观察                                                                                                                       |
| -------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `name`                                 | string                                          | 可为任意字符串，含空格（如 `"Frame 427319677"`）、中文、括号                                                               |
| `type`                                 | string                                          | 观察到 `"shapeLayer"`、`"textLayer"`；其余取值未抽样                                                                       |
| `id`                                   | string                                          | Figma 形如 `"207:522"`；亦观察到 UUID 形态（画板根节点）；存在 `I1992:22431;1992:22429` 这类分号复合形态（样本 C）`[实测]` |
| `frame`                                | `{x, y, width, height}`                         | x/y 为源画布全局坐标（见 §6 原点偏移）                                                                                     |
| `realFrame`                            | `{x, y, width, height}`                         | 样本中与 `frame` 值相同；二者是否会有差异 UNVERIFIED                                                                       |
| `transform`                            | `[[a,c,tx],[b,d,ty]]` 2×3 仿射矩阵              | 纯平移节点也存在该字段且 tx/ty 等于 frame 的 x/y。`[实测]`                                                                 |
| `rotation`                             | number                                          | 观察值 0                                                                                                                   |
| `radius`                               | `{value: number, boundVariables: {...}}` 或缺省 | 见 §5.3                                                                                                                    |
| `style`                                | 对象，见 §4                                     |                                                                                                                            |
| `text`                                 | 对象，见 §5.2                                   | 仅文本节点                                                                                                                 |
| `boundVariables`                       | 对象                                            | 见 §5.4                                                                                                                    |
| `visible`                              | boolean                                         |                                                                                                                            |
| `clipped`                              | boolean                                         |                                                                                                                            |
| `isMask`                               | boolean                                         |                                                                                                                            |
| `opacity`                              | number                                          |                                                                                                                            |
| `paths`                                | 数组                                            | 结构未展开记录                                                                                                             |
| `combinedFrame`                        | 对象                                            | 结构未展开记录                                                                                                             |
| `origin`                               | string                                          | 来源标识，观察值 `"figma"`（样本 D 实测；此前"对象"记录有误）                                                              |
| `hasExportImage` / `hasExportDDSImage` | boolean                                         |                                                                                                                            |

## 4. `style` 对象

```json
{
  "isEnabled": true,
  "opacity": 1,
  "blendMode": 0,
  "fills":  [ ... ],
  "borders": [ ... ],
  "shadows": [ ... ],
  "blurs":   [ ... ]
}
```

`[实测]`（样本 A 多节点）

### 4.1 fill（填充）

```json
{
  "type": "color",
  "color": {
    "a": 1,
    "r": 0.1450980392156863,
    "g": 0.1450980392156863,
    "b": 0.1450980392156863,
    "value": "rgba(37,37,37,1)",
    "type": "percentage",
    "boundVariables": { "color": { "name": "text-primary", "id": "VariableID:4:26" } }
  },
  "opacity": 1,
  "isEnabled": true,
  "blendMode": 0,
  "boundVariables": { "color": { "name": "text-primary", "id": "VariableID:4:26" } }
}
```

`[实测]`

- 颜色同时存在两份表示：归一化浮点通道 `a/r/g/b`（0..1）与字符串 `value`（`rgba(R,G,B,A)`，RGB 通道 0..255 整数 + alpha 0..1）。`[实测]`
- `boundVariables` 在**两个位置**重复出现：`fill.color.boundVariables.color` 与 `fill.boundVariables.color`。`[实测]`
- `type` 字段观察值 `"color"`。渐变填充在此导出链中的形状：lanhu-mcp 旧标注代码按 `fillType`（0=纯色、1=线性渐变，含 `gradient.from/to {x,y}` 与 `gradient.colorStops[{color{value}, position}]`）读取——该形状来自 Sketch 风格导出的代码路径，Figma 链路下是否同形 `[代码]`，未实测。

### 4.2 border（边框）

```json
{
  "blendMode": 0, "isEnabled": true, "opacity": 1,
  "lineAlignment": "inside", "style": "solid", "width": 1,
  "lineCap": "none", "lineJoin": "miter", "miterLimit": 4,
  "widths": {"left": 1, "right": 1, "top": 1, "bottom": 1},
  "color": { ...同 fill.color 形状... }
}
```

`[实测]`

- `lineAlignment` 观察值：`"inside"`。
- 同一边框的 `width` 与 `widths{left,right,top,bottom}` 并存。`[实测]`

### 4.3 shadow（阴影）

字段（来自代码读取）：`offsetX`、`offsetY`、`blurRadius`、`spread`、`color`、`isEnabled`。`[代码]`
样本中 shadow 的 `color.value` 出现过 `rgba(0,143,145,0.1)`、`rgba(144,147,153,0.1)`（带 alpha 的颜色）。`[实测]`

## 5. 文本与变量绑定

### 5.1 文本容器

```json
"text": {
  "style": { ...单个 run... },
  "value": "张老师",
  "frame": {"left": 32, "top": 223, "width": 48, "height": 26},
  "styles": [ ...run 数组... ]
}
```

`[实测]`

- **坐标系键名不一致**：layer 的 `frame` 用 `x/y/width/height`，文本容器的 `frame` 用 `left/top/width/height`。`[实测]`
- `styles` 为富文本 run 数组；`style` 是与首 run 等价的对象（两者同时存在）。`[实测]`

### 5.2 run（文本片段）

```json
{
  "from": 0, "to": 3, "length": 3, "content": "张老师",
  "font": {
    "postScriptName": "PingFang SC-Medium",
    "name": "PingFang SC",
    "size": 16, "fontWeight": 500, "type": "Medium",
    "align": "left", "verticalAlignment": "center",
    "lineHeight": {"value": 26, "unit": "PIXELS"},
    "letterSpacing": {"value": 0, "unit": "percent"},
    "underline": 0, "linethrough": false, "bold": false, "italic": false,
    "lineSpacing": 0
  },
  "color": { ...同 fill.color 形状... }
}
```

`[实测]`

- `from`/`to` 偏移按 **UTF-16 code unit** 计数，不是 Python/JS 的字符数（lanhu-mcp text.py 顶部声明，含对应换算处理）。`[代码]`
- `fontWeight` 为数值（观察到 400/500/600）；`type` 为字符串（`"Regular"`/`"Medium"`）。二者并存。`[实测]`
- `lineHeight.unit` 观察值 `"PIXELS"`；`letterSpacing.unit` 观察值 `"percent"`。其他单位取值未抽样。
- 一个节点可含多个 run（不同字号/字重分段）。`[实测]`（样本 B/C 的文字样式聚合显示同节点多 run）

### 5.3 `radius`（圆角）

```json
"radius": {"value": 4, "boundVariables": {...}}
```

- 形状如上（`value` + `boundVariables`）。`[实测]`（样本 A 首节点）
- **四角不同**的非均匀圆角在此导出链中的表现 UNVERIFIED。
- 样本 A 中 `radius.boundVariables` 为空/无绑定，而同一画板的颜色 `boundVariables` 存在——即**圆角变量的绑定不随颜色变量自动存在**。`[实测][单样本]`
- lanhu-mcp 旧标注代码还读取 `Border Radius/borderRadiussM` 风格的 Sketch 侧变量名，说明其他项目的导出中存在圆角变量名。`[代码]`

### 5.4 `boundVariables` 槽位

观察到的槽位与形状：

| 槽位             | 出现位置                | 形状                   |
| ---------------- | ----------------------- | ---------------------- |
| `color`          | 任意 `color` 对象内     | `{name, id}`           |
| `fills`          | layer 顶层 / style 顶层 | `[{name, id}]`（数组） |
| `strokes`        | layer 顶层              | `[{name, id}]`         |
| `textRangeFills` | layer 顶层              | `[{name, id}]`         |

`[实测]`

- `name` 可含 `/` 分隔的分组前缀，如 `"border/border-color-light"`（对应色值 `#E4E7ED`，样本 B/C）。`[实测]`
- `id` 形如 `"VariableID:4:26"`。`[实测]`
- **存在未绑定变量的颜色**：同一画板内 `rgba(0,0,0,1)`、`rgba(204,204,204,1)` 等色值无 `boundVariables`，与已绑定色并存。`[实测]`
- 观察到的完整变量名清单：样本 B 为 `text-primary`、`text-disabled`、`white`、`border/border-color-light`、`main-green`；样本 A 另有 `fill-lighter`、`text-placeholder`、`text-regular`。`[实测]`

## 6. 坐标事实

1. **画板原点不在 (0,0)**。样本 A 源坐标原点 `(5817, -6105)`，样本 C `(5124, 2936)`——全部 layer 的 `frame.x/y` 带此整体偏移。`[实测]`
2. **同一画板内坐标系可混杂**。normalize 层输出的 `coordinate_mapping.node_modes` 统计显示：样本 B 中 176 个节点为 local 模式、1 个节点为 translated 模式——即个别节点的坐标相对其他节点使用了不同基准，需要逐节点推断归一。`[实测]`
3. **引用光栅为 2x**。画布 375×1440（逻辑）对应引用图 750×2880 像素。该倍率存在于“画布 vs version.url 光栅”的图对之间；`meta.sliceScale=4` 与此倍率**不一致**（4 ≠ 2），二者关系上游未定义。`[实测]`
4. 引用光栅 URL 携带 OSS 处理参数 `x-oss-process`（如 `image/resize,l_4096/format,png`），剥离该参数后为原始尺寸光栅。`[实测]`
5. lanhu-mcp 对引用图与画布做长宽比一致性校验（误差 >1% 即拒绝），说明**引用光栅与源画布的长宽比被上游保证一致**（在样本上成立）。`[代码]`

## 7. 版本与资源

1. `/api/project/image` 返回 `versions[]`；每个版本含 `json_url`（本文档本体）与 `url`（引用光栅）。版本切换后 `json_url` 内容随版本变化。`[实测]`
2. **DDS schema 对有效当前版本可缺失**：样本 B、C 的当前 version id 调用 `store_schema_revise` 均返回“版本数据不存在”。即本文档（json_url 链）与 DDS schema 链是两条独立数据链，后者不保证可用。`[实测]`
3. `assets` 顶层数组与节点切图的关联方式未展开记录（切图信息由 lanhu-mcp 从 json_url 文档内自行解析）。`[代码]`

## 8. 已观察异常登记

| #   | 现象                                                                                              | 证据                                                          |
| --- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 1   | 画板原点非零且逐画板不同（两个样本相差数千像素）                                                  | §6.1 `[实测]`                                                 |
| 2   | 同一画板内节点坐标基准混杂（local 176 / translated 1）                                            | §6.2 `[实测]`                                                 |
| 3   | layers 扁平且子可先于父出现                                                                       | §2.2 `[代码]`                                                 |
| 4   | 节点 `id` 重复与缺失并存                                                                          | §2.5–2.6 `[代码]`                                             |
| 5   | `id` 存在分号复合形态（`I…;…`）                                                                   | §3 `[实测]`                                                   |
| 6   | `frame`（x/y）与文本 `frame`（left/top）键名不一致                                                | §5.1 `[实测]`                                                 |
| 7   | `boundVariables` 在颜色对象与其父 fill 上重复出现                                                 | §4.1 `[实测]`                                                 |
| 8   | 颜色双表示（浮点通道 + rgba 字符串）并存                                                          | §4.1 `[实测]`                                                 |
| 9   | 圆角变量绑定可与颜色变量绑定无关地缺失                                                            | §5.3 `[实测][单样本]`                                         |
| 10  | 文本 range 按 UTF-16 计数                                                                         | §5.2 `[代码]`                                                 |
| 11  | `sliceScale`（4）与引用光栅实际倍率（2）不一致且关系未定义                                        | §6.3 `[实测]`                                                 |
| 12  | DDS schema 链对当前有效版本返回“版本数据不存在”                                                   | §7.2 `[实测]`                                                 |
| 13  | 引用光栅 URL 携带可剥离的 OSS 处理参数                                                            | §6.4 `[实测]`                                                 |
| 14  | 无 cookie 访问 `/api/project/image` 出现 HTTP 418                                                 | 逆向 API 文档 `[实测]`                                        |
| 15  | `/api/project/images` 无任何分页参数，291 画板项目单次返回 ~206 KB                                | 逆向 API 文档 `[实测]`                                        |
| 16  | 时间格式两种并存：images 列表 ISO-8601 UTC；product_documents RFC 2822 GMT                        | 逆向 API 文档 `[实测]`                                        |
| 17  | run 的 `to` 与 `length` 可矛盾（`text.style` 顶层副本 from=0, to=1, length=6；`styles[]` 内正常） | 样本 D `[实测]`；蓝湖前端只消费 from+length，不读 to `[代码]` |
| 18  | `frame` 键名在 Figma 链路内部漂移：样本 A 为 `x/y`，样本 D 全部 53 节点为 `left/top`              | §9.3 `[实测]`                                                 |
| 19  | `radius` 存在四角形态（无 `value` 键，53/53 节点）                                                | §9.3 `[实测]`                                                 |
| 20  | `rotation` 带浮点噪声（30.000000445292073）且观察到 180                                           | 样本 D `[实测]`                                               |
| 21  | `origin` 为字符串 `"figma"`（§3 表中"对象"记录有误）                                              | 样本 D `[实测]`                                               |

## 9. 蓝湖 Web 前端消费侧逆向（design-detail bundle）

观察对象：`https://lhcdn.lanhuapp.com/web/js/design-detail.23049144.js`（2025-11 抓取，webpack 产物经 webcrack 拆包）。该 bundle 是标注页加载本文档的前端实现。证据等级沿用上文，另加：

- `[前端代码]` 来自拆包后源码的读取逻辑（d2c 转换器，webpack 模块 `LWKQ`）

### 9.1 处理管线

```
versions[].json_url → GET JSON → 按 URL 文件名分发：
  含 "FigmaJSON"  → d2c-figma 转换
  含 "MasterJSON" → d2c-master（MasterGo）
  含 "PSUXPJSON"  → d2c-ps-uxp
  含 "PSJSON"     → d2c-ps
  含 "XDJSON"     → d2c-xd
  否则            → 视为 Sketch 插件上传的内部格式，直接消费
→ 统一 "sketchPlugin" 内部模型（info[] + web_id/parentID 树）→ 渲染
```

d2c 转换器把本文档转成 **Sketch 插件链路的内部格式**（`type: "sketchPlugin"`）。因此内部模型的 `parentID`/`objectID` 等字段来自 Sketch 链路原文档；**对 Figma 链路的原始 JSON，前端只读 `id`，`objectID`/`do_objectID`/`parentID` 三种拼写在整个 bundle 中零访问**。`[前端代码]`

### 9.2 转换器实际读取的字段（Figma 链路）

文档层：`meta.sliceScale`（缺失时回退：按切图节点 `images.base` 查表 ios_1x=4 / ios_2x=2 / ios_3x=4/3，否则 2）、`meta.device`、`artboard`（含其 `style.fills` 渐变背景）。`meta.host` / `meta.plugin` / `meta.id` 未被读取。`[前端代码]`

layer 层（关键读取点）：

| 字段                      | 前端行为                                                                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `visible`                 | falsy → 整棵子树丢弃                                                                                                                                                           |
| `type`                    | 映射：shapeLayer→shape、groupLayer→layer-group、textLayer→text、bitmapLayer→bitmap、symbolMaster/symbolInstence/symbol→shape、artboard/artboard-group/framedGroupSection→frame |
| `hasExportImage` + `type` | 组合判断切图节点（映射后 type ∈ bitmap/frame/layer-group）；groupLayer 无 `image` 时不输出                                                                                     |
| `image`                   | `{imageUrl, svgUrl}`                                                                                                                                                           |
| `rotation`/`transform`    | 仅 0<rotation<360 生效；transform 取 [0][0],[1][0],[0][1],[1][1]；等于 [1,0,0,-1] 判定垂直翻转                                                                                 |
| `paths[0].radius`         | 四角 `{topLeft,topRight,bottomRight,bottomLeft}` 或裸值                                                                                                                        |
| `style.fills[].type`      | `"color"` / `"gradient"` 二选一处理                                                                                                                                            |
| `style.borders[]`         | `isEnabled`、`width`（thickness）、`lineAlignment`（inside/center/outside）、`color` 或 `gradient`；边框颜色变量从 **layer 顶层** `boundVariables.strokes` 读                  |
| `style.shadows[]`         | `isEnabled`、`inset`（内/外阴影）、`color`、**`blur`、`x`、`y`**、`spread` + 变量槽位 offsetX/offsetY/radius/spread                                                            |
| `style.blurs[]`           | `isEnabled`、`radius`、`type`（Gaussian/Background）                                                                                                                           |
| `text.style(s)[]`         | 只用 `from`+`length` 定位 run；字体 `postScriptName‖name`、`letterSpacing.unit` 处理 PERCENT/AUTO、`font.transform`（upper/lower 大小写）、渐变文本                            |
| `sharedStyle`             | `{fill,text,effects,stroke}` 各含 `name`，输出为色板名                                                                                                                         |
| `origin`                  | `=== "figma"` 且含 `componentGroup`/`componentName`/`componentProperties` 任一键 → 组件节点                                                                                    |
| `boundVariables`          | 槽位见 §5.4 增补；值可为对象或数组（长度 1 取首元素，否则映射为 name 数组）                                                                                                    |
| `layers`                  | 嵌套递归                                                                                                                                                                       |

**bundle 中零访问的键**：`combinedFrame`、`clipped`、`isMask`、`fillGeometry`、`strokeGeometry`、`subpaths`、`hasExportDDSImage`、`objectID`、`do_objectID`、`parentID`、`parentId`、`parent_id`、`booleanOperation`、`textRangeFills`（槽位）。`[前端代码]`——本文档记录这些键不代表前端消费，仅为数据形状观察。

### 9.3 样本 D（画板 cf434f09，53 节点）补充实测

1. `frame`/`realFrame` 全部 53 节点为 `left/top/width/height`（与样本 A 的 `x/y` 漂移）；文本容器 frame 同为 `left/top`。
2. `radius` 全部为四角形态；渐变填充实测形状：`{type: 0, stops: [{color, position}], from: {x,y}, to: {x,y}, transform: 2×3}`——前端读 `stops`，**非** `colorStops`（后者属 Sketch 链路形状）。
3. `artboard` 节点本身携带 layer 全套字段（name/style/radius/transform/opacity/origin 等），非 §1.1 假设的最小形状。
4. `assets` 为纯 URL 字符串数组（PNG/SVG 直链）；前端兜底逻辑取 `assets[0]` 作切片预览。切图节点靠 `image.imageUrl`/`image.svgUrl` 关联。
5. `layers` 为嵌套形态（同 json_url 内 artboard 树），与样本 B 的扁平形态并存。
6. 新增 `type` 观察值：`groupLayer`、`bitmapLayer`。

### 9.4 §5.4 槽位表增补（来自前端读取点）

| 槽位                                                                            | 位置                                    | 说明                                |
| ------------------------------------------------------------------------------- | --------------------------------------- | ----------------------------------- |
| `cornerRadius`                                                                  | layer 顶层                              | 单值圆角变量                        |
| `topLeftRadius` 等                                                              | layer 顶层/style 顶层                   | 四角圆角变量（§5.4 已录）           |
| `opacity`                                                                       | layer 顶层                              | 整层不透明度                        |
| `width` / `height`                                                              | layer 顶层                              | 尺寸                                |
| `strokeLeftWeight`                                                              | layer 顶层                              | 左侧描边粗细                        |
| `fontSize` / `lineHeight` / `letterSpacing` / `paragraphSpacing` / `characters` | layer 顶层                              | 文本排版变量                        |
| `offsetX` / `offsetY` / `radius` / `spread`                                     | shadow 内                               | 阴影变量（`radius` 此处指模糊半径） |
| `color`                                                                         | color 对象内 / shadow 内 / 渐变 stop 内 | 颜色变量                            |

---

_本文档仅记录观察。上游为无契约的私有接口，任何字段可能随版本变化；使用前应以当日抓包复核。_
