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

### 分页与搜索

`listProjectSectors`、`listProjectImages` 支持：

| 参数          | 类型        | 默认   | 说明                                                                                  |
| ------------- | ----------- | ------ | ------------------------------------------------------------------------------------- |
| `limit`       | integer ≥ 1 | 不分页 | 每页大小，设置后开启分页                                                              |
| `offset`      | integer ≥ 0 | `0`    | 起始位置                                                                              |
| `search`      | string      | —      | 按名称子串过滤，先过滤再分页                                                          |
| `text_offset` | integer ≥ 0 | —      | 仅当响应超出客户端限制时使用：把结果强制转为文本并跳过开头 N 个字符，会破坏 JSON 结构 |

### 错误返回

上游 API 失败或参数错误通常以文本内容返回，而不是 MCP 错误。批量工具会逐项处理，单个图层失败不影响其他图层，失败项统一以「以下图层处理失败」文本列出。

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

开启 `expand_images` 后，`images_ids` 会替换为包含 `name`、`id`、`url`、`width`、`height`、`update_time` 的 `images` 数组。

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

## getDesignVdom

获取画板底图和虚拟 DOM（HTML）。

| 参数                | 类型          | 默认   | 说明                                         |
| ------------------- | ------------- | ------ | -------------------------------------------- |
| `project_id`        | string (UUID) | 必填   | 项目 ID                                      |
| `image_id` / `name` | —             | 二选一 | 画板定位                                     |
| `include_image`     | boolean       | `true` | 是否同时返回底图；关闭后只返回 vdom          |
| `css_vars`          | boolean       | `true` | 把设计 token 输出为 CSS 变量并挂载 `<style>` |

返回内容：

1. `image` 内容块（`include_image=true` 且有原图时）。
2. 文本内容块，内含 `html` 代码块。

HTML 中的元素带 `lid` 属性（图层 ID），切图元素额外带 `slice` 属性，值为可用格式（如 `png`、`svg`）。这两个属性是后续导出工具的入口。

### CSS 变量

`css_vars=true` 时：

- token 绑定值写成 `var(--token)`。
- token 声明以 `<style>:root{...}</style>` 挂在文档上，与画板根元素并列。
- 在 `runDesignRuntime` 中可通过 `document.styleElement` 访问该样式表。

## runDesignRuntime

在画板虚拟 DOM 上执行 JS，返回所有 `console` 输出。

| 参数                | 类型          | 默认   | 说明                  |
| ------------------- | ------------- | ------ | --------------------- |
| `project_id`        | string (UUID) | 必填   | 项目 ID               |
| `image_id` / `name` | —             | 二选一 | 画板定位              |
| `code`              | string        | 必填   | 要执行的 JS 代码      |
| `css_vars`          | boolean       | `true` | 是否启用 CSS 变量模式 |

运行时提供：

- `document.artboardElement`（别名 `root`）：画板根元素。
- `element.querySelector` / `querySelectorAll`：按标签或 `[lid="…"]` 查询。
- `element.style`：标准 `CSSStyleDeclaration`，与最终渲染一致。
- `element.layout`：`{ position, left, top }`，相对最近父级原点。
- `element.info`：图层原始数据兜底。
- `console.log / info / warn / error / debug / table`：只有 console 输出会返回；`console.table` 会转成 Markdown 表格。

示例：

```js
const el = document.artboardElement.querySelector('[lid="图层id"]');
console.log(el.style.width, el.style.height, el.style.font);
console.table(
  [...document.artboardElement.querySelectorAll('text')].map((e) => ({
    text: e.textContent,
    size: e.style.fontSize,
  })),
);
```

## downloadDesignImage

下载整张画板原图。

| 参数                | 类型              | 默认    | 说明                                     |
| ------------------- | ----------------- | ------- | ---------------------------------------- |
| `project_id`        | string (UUID)     | 必填    | 项目 ID                                  |
| `image_id` / `name` | —                 | 二选一  | 画板定位                                 |
| `scale`             | number > 0        | `2`     | 导出倍率；`1` 重采样为原图一半尺寸       |
| `output`            | `image` \| `path` | `image` | 直接返回图片，或保存到临时目录并返回路径 |

`scale=2` 不触发重采样，直接返回蓝湖原图；其他倍率按比例重采样 PNG。

## downloadDesignSlice

按图层 `lid` 导出切图，支持一次传多个。

| 参数                | 类型              | 默认    | 说明                                      |
| ------------------- | ----------------- | ------- | ----------------------------------------- |
| `project_id`        | string (UUID)     | 必填    | 项目 ID                                   |
| `image_id` / `name` | —                 | 二选一  | 画板定位                                  |
| `lids`              | string[]          | 必填    | 图层 `lid` 列表，至少一个                 |
| `format`            | `png` \| `svg`    | `png`   | 输出格式                                  |
| `scale`             | number > 0        | `2`     | 导出倍率；SVG 不受影响                    |
| `output`            | `image` \| `path` | `image` | 返回图片/源码，或保存到临时目录并返回路径 |

行为：

- 只处理带切图资源的图层；`lid` 必须来自 `getDesignVdom` 的 HTML。
- 请求的格式缺失时回退到另一种可用格式。
- PNG 以图片内容返回；SVG 以源码文本返回。
- `output=path` 时每项返回 `lid: 绝对路径`。
- 同一画板内存在重复 `lid` 且请求命中时，该项报错。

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

## 临时文件

`output=path` 时文件写入 `<系统临时目录>/swan-lake/`，返回绝对路径。文件名经过跨平台安全字符清洗并附加原文件名的哈希，避免不同名称清洗后撞名。
