列出消息中心的通知消息，按时间倒序（不限定板块或模板）。

- `state`：`unread`（默认）只返回未读；`all` 全部；`history` 只返回已读。
- `source_type`：`project`（默认）/ `team` / `ts` / `company`。
- `project_id` / `team_id` 可限定范围；`about_me=true` 只看与我相关的消息。
- `template_type`：按模板类别过滤（如 `image` / `comment_image` / `product` / `comment_product` / `bookmark`）；不传返回全部消息。
- 分页：`page` 从 1 开始，`page_size` 1~100，默认 20。

消息通知与评论是两个系统：消息的 `read` 是通知的已读状态，只影响 `getUnreadMessageCount` / `listMessages`，与评论自身的已读状态无关。

每条消息包含 `msg_id`、`template`（`project_comment_new` / `project_comment_reply` / `project_comment_update` / `project_comment_del` / `project_image_new` / `project_image_del` / `project_card_new` / `project_sector_del` / `team_project_delete` 等）、`time`、`read`、`project_id`、`project_name`、`team_id`、`team_name`、`image_id`、`image_name`、`image_type`、`version_id`、`comment_id`、`comment`（评论正文摘要）、`sector_id`、`sector_name`、`bookmark_id`、`bookmark_name`、`user`；不适用的字段省略。标记消息已读用 `markAllMessagesRead`，不会改变评论的已读状态；`image_id` 可用于 `getDesignVdom` 查看评论，要标记评论已读需用 `getDesignVdom` 里画板根评论的 id 调 `markCommentRead`。

返回 `{ total, has_next, messages }`。
