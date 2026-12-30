编辑总看板评论或回复的正文（总看板评论，与画板评论是两套独立数据）。

- `comment_id` 来自 `getProjectBoardMap` 输出（根评论或 `replies` 里的回复）；只能修改 `from_self` 为 true（当前用户创建）的评论，否则报错。
- 工具会按 `comment_id` 反查评论所属锚点，拿到接口要求的 `resource_id` / `resource_type`（实测缺失或传错会返回 code=2「参数错误」；不需要 `anchor_id`）。
- 正文 `content` 是纯文本，@ 提及写成 `@[昵称](用户 id)`（用户 id 是 UUID，用 `searchTeamUsers` 查；昵称优先用团队昵称 `nickname`，为空时用用户昵称 `username`）；普通 `@昵称` 不会变成提及。工具会自动生成 `comment_text` 的 mention span 和 `at_list`。

返回 `{comment_id, update_time}`。
