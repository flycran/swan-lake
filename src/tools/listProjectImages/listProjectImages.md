返回项目下的设计画板，过滤掉文字卡片和链接卡片。画板 `id` 是 UUID，可直接用作 `image_id`；`sector_id` 来自 `listProjectSectors` 的分组 `id`。

已开启设计图转代码的画板会额外返回 `codegen: true`，可直接调用 `generateDesignCode`。
