在画板上新建评论，或回复已有评论（画板评论，与总看板评论 `getProjectBoardMap` 是两套独立数据）。

- 新建根评论：传 `image_id` 和 `x`、`y`（**画板内坐标 px**，与 `getDesignVdom` 评论的 `x`/`y` 同坐标系，范围是画板宽高）。工具会查最新版本 id 和宽高，换算成接口要求的 `position_x` / `position_y`（0~1）。
- 回复：传 `reply_to`（根评论的 `comment_id`，来自 `getDesignVdom` 输出）。蓝湖界面不支持回复的回复，只能回复根评论。
- 正文 `content` 是纯文本，@ 提及写成 `@[昵称](用户 id)`（用 `searchTeamUsers` 查）；普通 `@昵称` 不会变成提及。工具会生成 `content_rich_text`（mention span 用 `lh-user-id`）和 `users_id`。
- `comment_id` 由工具生成（UUID v4），返回后可交给 `updateImageComment` / `deleteImageComment` / 回复；`getDesignVdom` 读取的评论 id 与此一致。

返回 `{comment_id}`。
