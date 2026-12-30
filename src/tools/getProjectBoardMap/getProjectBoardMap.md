生成项目总看板的分组报告，返回 Markdown。已开启设计图转代码的画板会带有 `codegen: true`，可直接调用 `generateDesignCode`。

适合先理解总看板有哪些功能区域、这些区域之间是否有连线、哪些画板有评论；也可以按关键词、画板 ID 或组编号缩小范围，再用 `getDesignVdom` / `runDesignRuntime` 深入查看具体画板。分组依赖设计师按视觉关系摆放画板，摆放随意时自动分组不一定准确。

## 筛选规则

- 不传筛选条件时返回全部分组。
- `search` 是模糊匹配，可命中画板名称、文字卡片内容、链接卡片的 URL / 标题 / 描述和项目分组（sector）名称；sector 命中时该 sector 内全部画板都算命中。不搜索评论。
- `image_id` 和 `group` 是精确匹配。
- 命中一个画板时返回它所在的完整分组，分组内其它画板也会一起返回。
- 分组编号在全量和筛选结果里保持一致，不会重新编号。
- `Links` 只要起点或终点在返回画板里就保留；画板评论只有所在画板被返回时才保留。

## 输出格式

```md
# 分组

## G1

### 行

Row 0:

1. {"name":"登录页","id":"image-a","x":0,"y":0,"width":375,"height":812,"codegen":true}
2. {"name":"验证码页","id":"image-b","x":395,"y":0,"width":375,"height":812}

Row 1:

1. {"name":"首页","id":"image-c","x":0,"y":872,"width":375,"height":812}
2. empty

Row 2:

1. {"name":"临时说明","type":"text","id":"card-text","x":395,"y":872,"width":168,"height":53}
2. {"name":"项目官网","type":"link","id":"card-link","x":395,"y":1040,"width":560,"height":132,"url":"https://example.com","desc":"项目说明"}

### 附近

1. {"name":"G2","direction":"right","distance":120,"images":["设置","用户列表"]}

## Links

- from: image-a to: image-b

## Comment:

image: image-a

- {"id":"comment-1","name":"张三","content":"请 @[李四](3f2504e0-4f89-41d3-9a0c-0305e82c3301) 看下","date":"2025-01-01T00:00:00.000Z","from_self":true,"x":12,"y":34,"replies":[{"id":"reply-1","name":"李四","content":"已修改","date":"2025-01-01T01:00:00.000Z","from_self":false}]}
```

- `## G{n}`：分组编号。
- `### 行`：组内画板按位置组织的网格，`Row n` 从上到下，行内从左到右；`empty` 表示空位。`x/y` 是画板左上角在总看板上的逻辑坐标，输出时四舍五入为整数。设计图省略 `type`；文字卡片为 `text`，链接卡片为 `link`，并额外提供 `url` 和 `desc`。
- `codegen: true`：该画板已开启设计图转代码，可直接调用 `generateDesignCode`；未出现该字段表示未确认支持或未开启。
- `### 附近`：按距离从近到远排序的邻组，`distance` 输出时四舍五入为整数，为负表示包围盒重叠；`direction` 是八方位之一。`images` 只在邻组没出现在返回结果时提供。
- `## Links`：画板间连线，表示存在关联。
- `## Comment:`：挂在画板上的评论，结构与 `getDesignVdom` 的评论类似（`id`、`name`、`content`、`date`），`x/y` 是总看板画布坐标（与行里的 `x/y` 同坐标系，来自锚点 `ext_data.position`），输出时四舍五入为整数；`replies` 是嵌套回复，只带评论信息，没有坐标；未落在画板上的评论（包括画板已删除后残留的锚点）不输出。评论正文是归一化后的纯文本：接口 `comment_text` 里真实提及的 span（`<span data-type="mention" ... data-id="<用户 id>" data-label="<昵称>">`）会变成 `@[昵称](用户 id)`（昵称里的 `]`、`\` 会转义成 `\]`、`\\`），普通文本里的 `@xxx` 保持原样；HTML 标签和实体都已去掉，换行保留。`name` 是作者显示名（项目成员表 `id → 团队昵称 nickname`，为空时用用户昵称 `username`；解析不到时用锚点 `ext_data.user` 里的名字）；`from_self` 表示该评论/回复是否当前登录用户发的。日期是 ISO 8601。总看板评论与画板评论（`getDesignVdom`）是两套独立数据，互不可见；写/改/删用 `createBoardComment` / `updateBoardComment` / `deleteBoardComment`（修改/删除只能操作 `from_self` 为 true 的评论）。

## 使用建议

优先传 `search` / `image_id` / `group` 其中一个，避免全量报告占用上下文；只有确实需要总览时才只传 `project_id`。
