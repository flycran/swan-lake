编辑画板评论或回复的正文（画板评论，与总看板评论是两套独立数据）。

- `comment_id` 来自 `getDesignVdom` 输出（根评论或 `replies` 里的回复），工具会先读该画板评论确认存在；只能修改 `from_self` 为 true（当前用户创建）的评论，否则报错。
- 编辑根评论时会带上原评论的 `position_x` / `position_y` / `scale_x` / `scale_y` / `width` / `height` / `page_id`（与前端编辑一致）；编辑回复只传正文相关字段。
- 正文 `content` 是纯文本，@ 提及写成 `@[昵称](用户 id)`（用户 id 是 UUID，用 `searchTeamUsers` 查；昵称优先用团队昵称 `nickname`，为空时用用户昵称 `username`）；工具会重新生成 `content_rich_text` 和 `users_id`。

返回 `{comment_id}`；接口未匹配到评论也会返回 `00000`，所以这里先用读接口确认了评论存在。
