在画板上新建评论，或回复已有评论（画板评论，与总看板评论 `getProjectBoardMap` 是两套独立数据）。

- 新建根评论（推荐）：传 `image_id` 和 `lid`（来自 `getDesignVdom` 的 HTML）——评论自动落到该图层的右上角，不用算坐标。
- 新建根评论（兜底）：传 `image_id` 和 `x`、`y`（**卡片逻辑尺寸** px，范围 0 ~ `listProjectImages` 的 `width`/`height`，与 `getDesignVdom` 评论的 `x`/`y` 同坐标系）。工具查最新版本 id 和画板宽高，换算成接口要求的 `position_x` / `position_y`（0~1）。`lid` 和 `x`/`y` 不能同时传。
- 卡片逻辑尺寸不是设计坐标（`getDesignVdom` 的 vdom、1x 底图、`runDesignRuntime` 用的尺寸），两者比例不固定、可能相差数倍；两套尺寸在 `getDesignVdom` 的提示里一并给出。误用设计坐标会越界报错，报错里也会带上这两组尺寸。
- 回复：传 `reply_to`（根评论的 `comment_id`，来自 `getDesignVdom` 输出），不需要 `lid` / `x` / `y`。蓝湖界面不支持回复的回复，只能回复根评论。
- 正文 `content` 是纯文本，@ 提及写成 `@[昵称](用户 id)`（用户 id 是 UUID，用 `searchTeamUsers` 查）；普通 `@昵称` 不会变成提及。工具会生成 `content_rich_text`（mention span 用 `lh-user-id`）和 `users_id`。
- `comment_id` 由工具生成（UUID v4），返回后可交给 `updateImageComment` / `deleteImageComment` / 回复；`getDesignVdom` 读取的评论 id 与此一致。

返回 `{comment_id}`。
