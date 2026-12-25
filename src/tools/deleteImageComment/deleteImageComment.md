删除画板评论或回复（画板评论，与总看板评论是两套独立数据）。

`comment_id` 来自 `getDesignVdom` 输出（根评论或 `replies` 里的回复）；只能删除 `from_self` 为 true（当前用户创建）的评论，工具会先读评论校验存在与归属。删除根评论会一并删除其所有回复。接口的 `comment_id` 是查询参数而非 JSON body，`image_id` 与 `project_id` 必填。

删除成功返回 `{deleted: true, comment_id}`；`comment_id` 不存在或不允许删除时接口返回 code=10012「Comment is empty or not allowed」。
