# 写评论

总看板评论用 `createBoardComment` / `updateBoardComment` / `deleteBoardComment`，画板评论用 `createImageComment` / `updateImageComment` / `deleteImageComment`（两套评论互不可见；读评论分别用 `getProjectBoardMap` 和 `getDesignVdom`）。
评论与消息通知是两个系统：消息中心里都是系统通知，评论的创建、更新和删除也会各产生一条通知（不存在独立的评论通知功能）。两者已读互不影响：标记消息已读只减少未读通知数，不代表评论被标记为已读。
评论的已读只对画板根评论有效（回复无法标记已读），已读后 `getDesignVdom` 默认不再返回，需显式用 `comments: 'all'` 或 `'read'` 查看。
`markCommentRead` 标记某条画板根评论已读；`markAllMessagesRead` 把消息中心的通知全部标为已读（需 `--write`，可用 `source_type` / `project_id` / `team_id` / `template_type` 限定范围）。
评论正文里的 @ 提及写成 `@[昵称](用户 id)`：用户 id 是 UUID，用 `searchTeamUsers` 查；昵称优先用团队昵称 `nickname`，为空时用用户昵称 `username`。
