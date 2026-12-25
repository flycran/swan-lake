删除总看板评论或回复（总看板评论，与画板评论是两套独立数据）。

- `comment_id` 来自 `getProjectBoardMap` 输出（根评论或 `replies` 里的回复）；只能删除 `from_self` 为 true（当前用户创建）的评论，否则报错。
- 工具会按 `comment_id` 反查评论所属锚点，拿到 `resource_id` / `resource_type`（实测缺失会返回 code=300「无权限」；不需要 `anchor_id`）。
- 删掉锚点下最后一条评论时，锚点也会一起消失。

返回 `{deleted: true, comment_id}`。
