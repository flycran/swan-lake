# 写评论（已开启 `--write`）

总看板评论用 `createBoardComment` / `updateBoardComment` / `deleteBoardComment`，画板评论用 `createImageComment` / `updateImageComment` / `deleteImageComment`（两套评论互不可见；读评论分别用 `getProjectBoardMap` 和 `getDesignVdom`）。
评论正文里的 @ 提及写成 `@[昵称](用户 id)`，用户 id 是 UUID，用 `searchTeamUsers` 查。
