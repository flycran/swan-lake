在总看板上新建评论，或回复已有评论（总看板评论，与画板评论 `getDesignVdom` 是两套独立数据）。

- 新建评论（新锚点）：传 `image_id`、`x`、`y`，坐标是**总看板坐标**（与 `getProjectBoardMap` 输出里画板和评论的 `x`/`y` 同一坐标系）。工具会查该画板的 `latest_version` 组装锚点 `ext_data`，再调 anchor 更新把 `comment_id` 写回。
- 回复评论：传 `reply_to`（根评论的 `comment_id`，来自 `getProjectBoardMap` 输出）；工具会按该评论反查所属锚点。蓝湖界面不支持回复的回复，`reply_to` 只能传根评论。
- 正文 `content` 是纯文本，@ 提及写成 `@[昵称](用户 id)`（用户 id 是 UUID，用 `searchTeamUsers` 查）；普通 `@昵称` 不会变成提及。工具会自动生成 `comment_text` 里的 mention span 和 `at_list`。

返回 `{comment_id, anchor_id}`；`comment_id` 可用于后续 `updateBoardComment` / `deleteBoardComment` / 回复。
