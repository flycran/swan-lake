返回项目下的所有设计图。

`width`/`height` 是卡片逻辑尺寸（总看板和画板评论用的坐标），不是设计坐标尺寸（设计源画板尺寸）；两者比例不固定，同一画板的两套尺寸见 `getDesignVdom` 的提示。

已开启设计图转代码的画板会额外返回 `codegen: true`，可直接调用 `generateDesignCode`。
