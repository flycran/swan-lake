把一条画板根评论标记为已读（调用评论的 `PUT /api/project/comment`，`read: true`）。

- 只对画板根评论有效，回复无法标记已读。
- 已读后 `getDesignVdom` 默认的 `comments: 'unread'` 不再返回该评论，需显式传 `comments: 'all'` 或 `'read'` 查看。
- 改的是评论自身的已读状态，与消息中心通知的已读无关：`markCommentRead` 不会减少未读消息数，`markAllMessagesRead` 也不会把评论标为已读。
- `project_id`、`comment_id` 来自 `getDesignVdom` 输出的画板根评论 id；`team_id` 可选。

返回 `{ comment_id }`。
