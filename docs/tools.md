# 工具参考

Swan Lake 通过 stdio 暴露以下 MCP 工具。所有工具访问蓝湖 API 时都要求服务端配置 `LANHU_COOKIE`。

## 通用约定

### 定位画板

除列表工具外，设计类工具都支持两种定位方式：

| 参数         | 类型          | 必填 | 说明                                               |
| ------------ | ------------- | ---- | -------------------------------------------------- |
| `project_id` | string (UUID) | 是   | 项目 ID，来自蓝湖 URL 的 `pid` 或 `project_id`     |
| `image_id`   | string (UUID) | 否   | 画板 ID，来自 URL 的 `image_id`；传入后忽略 `name` |
| `name`       | string        | 否   | 画板名称；未传 `image_id` 时使用，必须唯一匹配     |

`name` 命中多个画板时会返回错误并列出候选画板及其 `image_id`，改用 `image_id` 重试即可。

### 图片倍率

图片输出默认 1x：像素与画板设计坐标 1:1，LLM 目测的像素坐标可以直接当作设计坐标使用。`downloadDesignSlice` 与 `getDesignNodeImage` 默认 2x，需要更高画质时用 `scale` 显式指定倍率。

### 分页与搜索

`listTeams`、`listTeamProjects`、`listProjectSectors`、`listProjectImages` 支持：

| 参数          | 类型        | 默认   | 说明                                                                                                   |
| ------------- | ----------- | ------ | ------------------------------------------------------------------------------------------------------ |
| `limit`       | integer ≥ 1 | 不分页 | 每页大小，设置后开启分页                                                                               |
| `offset`      | integer ≥ 0 | `0`    | 起始位置                                                                                               |
| `search`      | string      | —      | 按名称子串过滤                                                                                         |
| `text_offset` | integer ≥ 0 | —      | 仅当响应超出客户端限制时使用：跳过文本开头 N 个字符（会破坏 JSON 结构），并在 `## 提示` 块注明截断情况 |

## listTeams

列出当前账号加入的全部团队。

| 参数                                          | 类型 | 默认 | 说明       |
| --------------------------------------------- | ---- | ---- | ---------- |
| `limit` / `offset` / `search` / `text_offset` | —    | —    | 见通用约定 |

返回：

```json
{
  "total": 1,
  "teams": [
    {
      "id": "…",
      "name": "设计团队"
    }
  ]
}
```

只返回定位所需的 `id` 与 `name`，不暴露角色、席位、到期时间等对后续操作无用的账号字段。

## listTeamProjects

列出指定团队下的全部项目。工作台条目按 `parent_id` 组织，顶层为 `0`。

| 参数                                          | 类型          | 默认 | 说明                                |
| --------------------------------------------- | ------------- | ---- | ----------------------------------- |
| `team_id`                                     | string (UUID) | 必填 | 团队 ID，可通过 `listTeams` 获取    |
| `parent_id`                                   | integer ≥ 0   | `0`  | 父文件夹的工作台条目 id；顶层为 `0` |
| `limit` / `offset` / `search` / `text_offset` | —             | —    | 见通用约定                          |

返回：

```json
{
  "total": 1,
  "projects": [
    {
      "id": 1,
      "name": "swan-lake",
      "type": "dc_prj",
      "project_id": "…",
      "parent_id": 0,
      "update_time": 1700000000
    }
  ]
}
```

`type=dc_prj` 表示蓝湖设计图项目，返回的 `project_id` 可直接传给其他工具。

默认 `parent_id=0` 只列团队顶层；把返回项的 `id` 作为 `parent_id` 再调用，可继续查看子文件夹内容。

## listProjectSectors

列出项目下的分组。

| 参数                                          | 类型          | 默认    | 说明                                       |
| --------------------------------------------- | ------------- | ------- | ------------------------------------------ |
| `project_id`                                  | string (UUID) | 必填    | 项目 ID                                    |
| `expand_images`                               | boolean       | `false` | 把分组的 `images_ids` 展开为 `images` 详情 |
| `limit` / `offset` / `search` / `text_offset` | —             | —       | 见通用约定                                 |

返回：

```json
{
  "total": 2,
  "sectors": [
    {
      "name": "首页",
      "id": "…",
      "images_ids": ["…"]
    }
  ]
}
```

开启 `expand_images` 后，`images_ids` 会替换为包含 `name`、`id` 等信息的 `images` 数组。

## listProjectImages

列出项目下的画板。

| 参数                                          | 类型          | 默认 | 说明                 |
| --------------------------------------------- | ------------- | ---- | -------------------- |
| `project_id`                                  | string (UUID) | 必填 | 项目 ID              |
| `sector_id`                                   | string (UUID) | —    | 只返回该分组下的画板 |
| `limit` / `offset` / `search` / `text_offset` | —             | —    | 见通用约定           |

返回：

```json
{
  "name": "项目名称",
  "total": 12,
  "images": [
    {
      "name": "首页",
      "id": "…",
      "url": "…",
      "width": 750,
      "height": 1624,
      "update_time": "…"
    }
  ]
}
```

## getProjectBoardMap

分组完全由画板坐标推导，不依赖 `project_sectors` 分组接口。

生成项目总看板的 Markdown 分组报告。

流程：

1. 用全量 images 运行分组算法，得到稳定的 `G1 / G2 / ...` 组编号。
2. 再按筛选条件筛选组；命中的组保留组内全部画板。
3. Links 保留 `from/to` 至少一端属于筛选后 images 的连线。
4. `search` 额外匹配 `project_sectors.sector.name`；sector 名称命中时，该 sector 的全部 images 都算搜索命中。
5. 画板评论只保留挂载 image 属于筛选后 images 的评论。
6. 对每个返回组计算附近组，并复用筛选后的组集合。

| 参数                  | 类型          | 默认   | 说明                                                            |
| --------------------- | ------------- | ------ | --------------------------------------------------------------- |
| `project_id`          | string (UUID) | 必填   | 项目 ID                                                         |
| `search`              | string        | —      | 模糊匹配 image 名称、文字卡片内容和链接卡片的 URL / 标题 / 描述 |
| `image_id`            | string        | —      | 精确匹配画板 ID                                                 |
| `group`               | string        | —      | 精确匹配全量组编号，如 `G1`                                     |
| `include_links`       | boolean       | `true` | 是否读取 `multi_info` 连线                                      |
| `include_annotations` | boolean       | `true` | 是否读取画板评论锚点                                            |
| `text_offset`         | number        | —      | 见通用约定                                                      |

输出示例：

```markdown
# 分组

## G1

### 行

Row 0:

1. {"name":"登录页","id":"uuid-a","x":0,"y":0,"width":375,"height":812}
2. {"name":"验证码页","id":"uuid-b","x":395,"y":0,"width":375,"height":812}

### 附近

1. {"name":"G2","direction":"right","distance":123,"images":["首页"]}

## Links

- from: uuid-a to: uuid-b

## Comment:

image: uuid-a

- {"id":"comment-1","x":12,"y":34,"name":"张三","content":"间距不对"}
```

说明：

- 连线和评论锚点分别通过单次请求读取接口当前返回的数据。
- `GroupedImages.grid` 是显式的行 -> 列 -> 节点结构；工具输出里空格子写作 `empty`。
- 筛选命中的组会保留组内全部画板；组内未直接命中搜索的画板也会返回。
- `Links` 只要 `from/to` 至少一端在筛选后的 images 里就保留。
- 附近每项包含 `distance`；邻组如果本身也已被筛选返回，则不输出 `images`，避免重复展开。
- 组编号始终来自全量分组；筛选后不会重编号。
- 附近距离使用组包围盒 Manhattan 距离；包围盒重叠时对应分量为负数。
- 附近阈值是当前组内最大画板对角线长度的 2 倍。
- 画板评论 `x/y` 是相对挂载画板的坐标。
- 游离评论（总看板评论）不输出。
- 内容过长时用 `search`、`image_id` 或 `group` 缩小范围。

## getDesignVdom

获取画板底图、虚拟 DOM（HTML）和画板评论。

| 参数                | 类型                  | 默认     | 说明                                          |
| ------------------- | --------------------- | -------- | --------------------------------------------- |
| `project_id`        | string (UUID)         | 必填     | 项目 ID                                       |
| `image_id` / `name` | —                     | 二选一   | 画板定位                                      |
| `include_image`     | boolean               | `true`   | 是否同时返回底图；关闭后只返回 vdom           |
| `comments`          | `false` / string enum | `unread` | 评论筛选：`false` / `unread` / `read` / `all` |
| `css_vars`          | boolean               | `true`   | 把设计 token 输出为 CSS 变量并挂载 `<style>`  |

返回内容：

1. `image` 内容块（`include_image=true` 且有原图时）。
2. 文本内容块，内含 `html` 代码块。
3. 文本内容块，内含 `json` 代码块，承载画板评论。

HTML 中的元素带 `lid` 属性（图层 ID）和 `name` 属性（图层名，没有名称时不写），切图元素额外带 `slice` 属性，值为 `png`、`svg` 或 `png svg`。这些属性是后续查询和导出工具的入口。

### CSS 变量

`css_vars=true` 时：

- token 绑定值写成 `var(--token)`。
- token 声明以 `<style>:root{...}</style>` 挂在文档上，与画板根元素并列。
- 在 `runDesignRuntime` 中可通过 `document.styleElement` 访问该样式表。

### 评论

`comments` 默认返回未读评论；传 `false` 不返回评论块；`read` 只返回已读评论；`all` 返回全部评论，并在每条评论上额外返回 `read`。

每条评论包含评论人 `name`、`content`、创建时间 `date`、画板坐标 `x`/`y`、该坐标命中的最近节点 `lid` 和 `replies`。接口返回的 `position_x`/`position_y` 是画板相对百分比，工具会乘以画板尺寸后保留整数部分。回复不挂在画板上，因此 `replies` 不包含 `x`/`y` 和 `lid`。

## generateDesignCode

把画板的设计图转代码元数据生成 HTML / CSS / Tailwind 代码。仅支持已开启设计图转代码且当前版本存在可用 schema 的画板。

| 参数                | 类型                          | 默认     | 说明                                                                |
| ------------------- | ----------------------------- | -------- | ------------------------------------------------------------------- |
| `project_id`        | string (UUID)                 | 必填     | 项目 ID                                                             |
| `image_id` / `name` | —                             | 二选一   | 画板定位                                                            |
| `format`            | `css` / `inline` / `tailwind` | `css`    | `css` 返回 HTML + CSS；`inline` 写回 `style`；`tailwind` 输出工具类 |
| `textOutput`        | `inline` / `file`             | `inline` | `inline` 直接返回文本；`file` 保存到本地文件并返回路径              |

返回内容：

1. `format=css`：文本内容块，内含 HTML 和 CSS 两个代码块。
2. `format=inline`：文本内容块，内含一个带 `style` 属性的 HTML 代码块。
3. `format=tailwind`：文本内容块，内含一个带 Tailwind 工具类的 HTML 代码块。
4. `textOutput=file`：不返回内联代码块，而是把各文本输出分别保存为本地临时文件并返回文件路径。

Tailwind 输出使用 twirlwind 转换，颜色不做近似匹配；无法精确使用标准工具类时使用 arbitrary value 或 arbitrary property，无法无损转换时直接报错。

文本节点输出为 `span`，图片节点输出为 `img`，容器节点输出为 `div`。图片 `src` 来自 code 元数据，会保留静态切图地址或动态绑定表达式。手动导出的 SVG 切图不属于该工具。

## runDesignRuntime

在画板虚拟 DOM 上执行 JS，代码在 async 上下文中执行，可以直接使用顶层 `await`；`console` 输出会随执行实时返回，`console.crop` 截取的图片会一并返回。

不需要用 `(async () => { … })()` 包裹代码：自调用函数返回的 Promise 不会被等待，其中的异常也不会作为工具异常返回。

虚拟 DOM 只读，运行时的修改不会保存。

| 参数                | 类型          | 默认   | 说明                  |
| ------------------- | ------------- | ------ | --------------------- |
| `project_id`        | string (UUID) | 必填   | 项目 ID               |
| `image_id` / `name` | —             | 二选一 | 画板定位              |
| `code`              | string        | 必填   | 要执行的 JS 代码      |
| `css_vars`          | boolean       | `true` | 是否启用 CSS 变量模式 |

运行时提供：

- `document.artboardElement`（别名 `root`）：画板根元素。
- `document.styleElement`：`css_vars=true` 且存在 token 时的 `<style>` 节点。
- `document.elementsFromPoint(x, y)`：按画板坐标返回完整命中栈，从最上层到最下层；只包含 `view`，`text` 不参与命中；非法坐标返回 `[]`。每项为 `view`，提供 `lid` / `name` / `type` / `rect` / `slice` 和 `toJSON()`。
- `document.findByText(text, { exact } = {})`：按 `textContent` 在整个画板的文本图层中查找；默认子串匹配、大小写敏感，`exact: true` 为完全相等；返回 `view` 数组；空字符串返回 `[]`。没有 `findByName`，图层名用 `[name="…"]` / `[name*="…"]` 查询。
- `element.findByText(text, { exact } = {})`：只在该元素的后代中查找，不包含元素自身，行为与 `element.querySelectorAll` 一致；搜索整张画板用 `document.findByText`。
- `document.elementFromPoint(x, y, level = 1)`：按画板坐标返回从上层到下层的第 N 个图层 `view`，`level=1` 为最上层。`level` 表示命中顺序，不是 DOM 深度。只有图层 `view` 参与命中，且要求自身矩形包含坐标；四条边都算命中（`left` / `top` / `right` / `bottom` 边界上的点也会命中），相邻元素共享边缘时可能同时命中，最终按 `level` 顺序返回。`text` 不参与命中，详见下方。祖先不会因后代命中而自动补位。非法坐标或越界返回 `null`。
- `document.querySelector` / `querySelectorAll`：按标签（`view`、`text`）、`[lid="…"]`、`[name="…"]` / `[name*="…"]`、`[slice]` / `[slice~="svg"]` 查询整个画板（包含画板根）；定位图层时优先用 `[lid]`。需要限定子树时再用 `element.querySelectorAll`。
- `element.style`：标准 `CSSStyleDeclaration`，构建时已写入完整内联样式。
- `element.info` / `element.layout` / `element.lid` / `element.name` / `element.type` / `element.slice` / `element.rect`：仅图层 `view` 提供；`element.layout` 为 `{ position, left, top }`，相对最近父级原点；`element.rect` 为画板坐标系 `{ x, y, width, height }`。`text` 是文本内容元素，不带图层级数据。
- `element.getBoundingClientRect()`：返回图层在画板坐标系中的包围盒，结果实现 `toJSON()`；需要文本图层几何时取外层 `view`。
- `console.log / info / warn / error / debug / table`：输出实时返回；对象与数组输出 JSON 代码块，标量输出行内代码，`console.table` 转为 Markdown 表格。数组中的 `view` 会通过 `toJSON()` 输出 `{ lid, name, type, rect, slice? }`。
- `console.crop(element)`：异步截取指定元素为 PNG，必须使用 `await`；截取的图片会一并返回，传入元素需有有效尺寸。

### 图层 view 与文本 text

文本图层在虚拟 DOM 中是一个 `view` 包含一个或多个 `text`：

```html
<view lid="图层id" name="图层名">
  <text>第一段</text>
  <text>第二段</text>
</view>
```

- `view` 是图层节点，带 `lid`、`name`、位置和尺寸，可读取 `element.info` / `element.layout`，也用于命中查询和截图。
- `text` 是文本内容节点，只承载文字和文本样式，没有 `lid`、位置和尺寸，不参与命中。富文本的多个 `text` 都属于同一个外层 `view`。
- 定位文本图层时用外层 `view` 或 `[lid]`；按文本查找用 `document.findByText`（全画板）或 `element.findByText`（元素子树）；读取文字用 `text.textContent`。

`slice` 属性值为 `png`、`svg` 或 `png svg`。列出所有可切图层用 `[slice]`，列出含 SVG 的图层用 `[slice~="svg"]`；不要用 `[slice="svg"]`，它不会匹配同时含两种格式的图层。`:has-text()` 不是标准 CSS，会抛 `Unknown pseudo-class`，应改用 `document.findByText`。

示例：

```js
const el = document.artboardElement.querySelector('[lid="图层id"]');
console.log(el.style.width, el.style.height, el.style.font);

console.table(
  [...document.querySelectorAll('text')].map((e) => ({
    text: e.textContent,
    size: e.style.fontSize,
  })),
);

// 完整命中栈（自造画板示例）
console.log(document.elementsFromPoint(24, 24));

// 按文本 / 名称
const titles = document.findByText('设置');
const gears = document.querySelectorAll('[name="设置图标"]');
console.log(
  titles,
  [...gears].map((el) => el.toJSON()),
);

// 可切图层清单
console.table([...document.querySelectorAll('[slice]')].map((el) => el.toJSON()));

// 顶层 await 直接可用，无需自调用函数
await console.crop(el);
```

## downloadDesignImage

下载整张画板原图。

| 参数                | 类型              | 默认    | 说明                                     |
| ------------------- | ----------------- | ------- | ---------------------------------------- |
| `project_id`        | string (UUID)     | 必填    | 项目 ID                                  |
| `image_id` / `name` | —                 | 二选一  | 画板定位                                 |
| `scale`             | number > 0        | `1`     | 目标导出倍率，默认 1；传 2 导出 2x       |
| `output`            | `image` \| `path` | `image` | 直接返回图片，或保存到临时目录并返回路径 |

默认输出 1x PNG：像素与画板设计坐标 1:1，适合 LLM 直接看图并按坐标定位。显式 `scale` 可改目标倍率（如 `scale=2` 导出 2x）。

## downloadDesignSlice

按图层 `lid` 导出切图，支持一次传多个。

| 参数                | 类型              | 默认    | 说明                                      |
| ------------------- | ----------------- | ------- | ----------------------------------------- |
| `project_id`        | string (UUID)     | 必填    | 项目 ID                                   |
| `image_id` / `name` | —                 | 二选一  | 画板定位                                  |
| `lids`              | string[]          | 必填    | 图层 `lid` 列表，至少一个                 |
| `format`            | `png` \| `svg`    | `png`   | 输出格式                                  |
| `scale`             | number > 0        | `2`     | 目标导出倍率；SVG 是矢量，不受 2x 约束    |
| `output`            | `image` \| `path` | `image` | 返回图片/源码，或保存到临时目录并返回路径 |

行为：

- 只处理带切图资源的图层；`lid` 可来自 `getDesignVdom` 的 HTML，或 `runDesignRuntime` 中 `[slice]` / `[slice~="svg"]` / `[slice~="png"]` 的查询结果。非切图图层会返回“图层不是切图”，需要设计师添加切图。
- PNG 默认输出 2x：源不是 2x（1x/3x/4x）时会重采样到 2x。
- PNG 以图片内容返回；SVG 是矢量，原样返回且不受 2x 约束。
- `output=path` 时每项返回 `lid: 绝对路径`。

## getDesignNodeImage

按图层 `lid` 从画板底图裁剪节点截图，支持一次传多个。与 `downloadDesignSlice` 不同，不要求图层是切图，任意有有效尺寸的图层都可以截取。

| 参数                | 类型              | 默认    | 说明                                 |
| ------------------- | ----------------- | ------- | ------------------------------------ |
| `project_id`        | string (UUID)     | 必填    | 项目 ID                              |
| `image_id` / `name` | —                 | 二选一  | 画板定位                             |
| `lids`              | string[]          | 必填    | 图层 `lid` 列表，至少一个            |
| `scale`             | number > 0        | `2`     | 导出倍率                             |
| `output`            | `image` \| `path` | `image` | 返回图片，或保存到临时目录并返回路径 |

节点坐标按底图尺寸换算，超出底图边界的部分会被裁剪；截取区域完全在底图外时该项失败。

## compareDesignImage（实验性）

> 实验性功能：参数和返回结构可能随使用反馈调整；像素级对比无法直接判断具体 CSS 属性。

把画板设计图与实现截图做对比，返回差异比例、差异包围盒、3×3 分布、Top 差异区域及其候选图层 `lid`，并附差异图。截图只支持本地绝对路径或 base64/data URL，**不访问网络**。

| 参数                 | 类型                               | 默认       | 说明                                                         |
| -------------------- | ---------------------------------- | ---------- | ------------------------------------------------------------ |
| `project_id`         | string (UUID)                      | 必填       | 项目 ID                                                      |
| `image_id` / `name`  | —                                  | 二选一     | 画板定位                                                     |
| `screenshot_path`    | string                             | —          | 截图本地绝对路径；与 `screenshot_base64` 二选一              |
| `screenshot_base64`  | string                             | —          | 裸 base64 或 `data:image/...;base64,...`                     |
| `design_crop`        | `{x,y,width,height}`               | 整张画板   | 设计图裁剪；数字按 px，`"10px"` 按 px，`"10%"` 相对画板宽高  |
| `screenshot_crop`    | `{x,y,width,height}`               | 整张截图   | 截图裁剪；数字按 px，`"10px"` 按 px，`"10%"` 相对截图宽高    |
| `compare_size`       | `auto` \| `design` \| `screenshot` | `auto`     | 统一比例的基准；`auto` 不放大任何一方                        |
| `aspect_mode`        | `strict` \| `fill`                 | `strict`   | 宽高比不一致时：报错或拉伸                                   |
| `threshold`          | number 0–1                         | `0.1`      | pixelmatch 感知色差阈值，越小越敏感                          |
| `include_aa`         | boolean                            | `false`    | 是否把抗锯齿像素计入差异                                     |
| `grid_size`          | integer 4–128                      | `16`       | 差异区域聚合块大小（对比画布像素）                           |
| `max_regions`        | integer 1–50                       | `8`        | 返回的差异区域上限                                           |
| `ignore_regions`     | `{x,y,width,height}[]`             | `[]`       | 忽略区域（状态栏、时间、头像等），坐标相对 `screenshot_crop` |
| `max_compare_pixels` | integer                            | `10000000` | 对比画布像素上限，超出时等比缩小                             |
| `output`             | `image` \| `path`                  | `image`    | 返回图片，或把差异图写入临时目录并返回路径                   |

裁剪坐标（`design_crop` / `screenshot_crop` / `ignore_regions`）统一支持三种形态：

- 数字：按 px；
- `"10px"`：按 px；
- `"10%"`：0-100 百分比，分别相对画板 / 截图 / `screenshot_crop` 的宽高。

行为：

- 设计图原图按接口原图（通常 2x）解析；对比前把设计裁剪区和截图裁剪区缩放到同一画布。
- 默认 `compare_size=auto`，取较低采样密度，不放大任何一方；`aspect_mode=strict` 时宽高比误差超过 0.5% 直接报错。
- 差异区域按 `grid_size` 分块聚合，再按几何覆盖率归属到候选图层；`slice` 类型降权。
- 文字抗锯齿、动态内容、滚动条可能造成误报，可用 `threshold`、`include_aa`、`ignore_regions` 调整。
- 不自动搜索位移；整体偏移会表现为大面积差异。

## 临时文件

`output=path` 时文件写入 `<系统临时目录>/swan-lake/file/`，返回绝对路径。文件名使用随机 UUID，避免撞名。

## 产品文档（实验性）

> 实验性功能：接口与返回结构可能随使用反馈调整。

产品文档是项目里的 PRD / 原型等文件，通过 `listProductDocuments` 获取。按 `type` 分两类：

- `axure`：可读页面目录、页面 HTML、页面截图
- `pdf` / `word` / `ppt` / `excel`：只能下载源文件，内容读取交给本地工具

### 浏览器（可选）

不装浏览器也能用：文档列表、页面目录、页面 HTML、源文件下载都不需要它。只有页面截图（`getProductDocumentPage` 的 `image` / `path`、`getProductDocumentPages` 的 `screenshots=true`）需要 Chromium。

按优先级：

1. **推荐**：装一个专用内核

   ```bash
   npx playwright-core install chromium
   ```

2. **其次**：指定已有浏览器，任选一个环境变量

   | 变量                           | 说明                                                   |
   | ------------------------------ | ------------------------------------------------------ |
   | `SWAN_LAKE_BROWSER_EXECUTABLE` | 浏览器可执行文件路径                                   |
   | `SWAN_LAKE_BROWSER_CHANNEL`    | Playwright `channel` 值，原样透传给 Playwright         |
   | `SWAN_LAKE_BROWSER_CDP`        | 已开启调试端口的浏览器地址，如 `http://127.0.0.1:9222` |

   三个变量同时设置会报配置冲突。工具不会自动探测系统浏览器，不配置就只用第 1 种安装的内核。

### listProductDocuments（实验性）

列出项目下的产品文档。

| 参数                                          | 类型 | 默认 | 说明       |
| --------------------------------------------- | ---- | ---- | ---------- |
| `team_id` / `project_id`                      | uuid | —    | 必填       |
| `limit` / `offset` / `search` / `text_offset` | —    | —    | 见通用约定 |

返回：

```json
{
  "total": 2,
  "documents": [
    {
      "doc_id": "2ee2f726-aedb-43f0-a73a-0f39d553a48e",
      "name": "蓝湖演示Axure文档",
      "type": "axure",
      "update_time": "2020-09-29T03:40:36.000Z"
    }
  ]
}
```

### downloadProductDocuments（实验性）

把非 Axure 文档下载到本地，返回绝对路径。只下载，不解析内容。

| 参数         | 类型        | 说明            |
| ------------ | ----------- | --------------- |
| `project_id` | uuid        | 必填            |
| `doc_ids`    | uuid[] 1–20 | 要下载的文档 ID |

每个文件一行「名称（类型）+ 绝对路径」：

```text
【蓝湖 Axure 客户端】教程（pdf）
/tmp/swan-lake/axure-file/ead26e96-….pdf
```

- 文件按源文件地址的末段命名，同一文件重复调用直接复用
- 文件放在系统临时目录，可能被系统清理
- 单个文件下载失败时出现在响应的「提示」里，不影响其它文件
- Axure 文档会提示改用 `getProductDocumentPages`

### getProductDocumentPages（实验性）

返回 Axure 文档的页面目录。

| 参数          | 类型    | 默认    | 说明                                                 |
| ------------- | ------- | ------- | ---------------------------------------------------- |
| `project_id`  | uuid    | —       | 必填                                                 |
| `doc_id`      | uuid    | —       | 必填                                                 |
| `screenshots` | boolean | `false` | 为每页生成截图并返回路径，最多 20 页；需要浏览器内核 |

返回：

```json
{
  "document": { "doc_id": "…", "name": "蓝湖演示Axure文档", "version": "…" },
  "total": 11,
  "pages": [{ "file": "发现-推荐.html", "name": "发现-推荐", "path": ["蓝湖音乐APP"], "depth": 2 }]
}
```

`screenshots=true` 时每页多一个 `screenshot` 字段，值为本地 PNG 绝对路径。

### getProductDocumentPage（实验性）

读取 Axure 文档的单个页面。

| 参数         | 类型                        | 默认    | 说明                                       |
| ------------ | --------------------------- | ------- | ------------------------------------------ |
| `project_id` | uuid                        | —       | 必填                                       |
| `doc_id`     | uuid                        | —       | 必填                                       |
| `page`       | string                      | —       | 页面文件名，取自 `getProductDocumentPages` |
| `output`     | `html` \| `image` \| `path` | `image` | 截图、HTML，或截图路径                     |

- `image`（默认）：返回整页截图，效果最直观
- `html`：返回页面 HTML，样式已内联，图片与链接指向原始地址；不需要浏览器
- `path`：把整页截图写入临时目录并返回绝对路径

`image` 和 `path` 需要本机有 Chromium：首次使用可执行 `npx playwright-core install chromium`。浏览器不可用时改用 `output=html`。
