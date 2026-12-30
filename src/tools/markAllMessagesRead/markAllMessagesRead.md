把消息中心的通知消息全部标记为已读（`POST /api/msg_center/server/mark_read`，`read_all: true`），不限定模板类别；可用 `source_type` / `team_id` / `project_id` / `template_type` 限定范围。

- `source_type`：范围，`all`（默认）/ `team` / `project` / `ts` / `company`。
- `team_id` / `project_id` 可进一步限定范围。
- `template_type`：只标记该模板类别的消息（如 `image` / `comment_image` / `product` / `comment_product` / `bookmark`）；不传标记全部消息。
- 只改消息中心里通知的已读状态，不会把评论标记为已读；评论自身的已读状态（影响 `getDesignVdom` 的未读筛选）用 `markCommentRead`。

返回 `{ ok: true }`。
