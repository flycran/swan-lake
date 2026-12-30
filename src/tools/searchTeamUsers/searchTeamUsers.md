按关键词搜索团队成员，用于评论 @ 提及时查用户 id。

`team_id` 必填（可通过 `listTeams` 获取）；`keyword` 省略或为空字符串时返回默认成员列表。返回只保留 `user_id` / `username` / `nickname`，不返回手机号、邮箱等敏感字段：`username` 是用户昵称，`nickname` 是团队昵称（可能为空）。

评论里的提及统一写成 `@[昵称](用户 id)`（用户 id 是 UUID）：显示名优先用团队昵称 `nickname`，为空时用用户昵称 `username`（即 `nickname || username`），`user_id` 填在圆括号里。写入评论工具会自动转换成对应系统的 mention span 并生成 `at_list` / `users_id`。
