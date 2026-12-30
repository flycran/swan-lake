获取消息中心的未读通知数量（不限定板块或模板；可用 `source_type` / `team_id` / `project_id` / `template_type` 限定）。这里的未读是消息通知的未读，与评论自身的已读状态无关。

- `source_type`：统计范围，`all`（默认）/ `team` / `project` / `ts` / `company`；`count` 是该范围内的未读消息数。
- `team_id` / `project_id` 可进一步限定范围。
- `template_type`：按模板类别过滤（如 `image` / `comment_image` / `product` / `comment_product` / `bookmark`）；不传统计全部消息。
- 需要逐条查看时用 `listMessages`。

返回 `{ count }`。
