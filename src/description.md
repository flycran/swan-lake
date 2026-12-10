# 蓝湖(lanhu)设计图和产品文档 Read MCP

用户要求访问蓝湖设计图(https://lanhuapp.com/web/*)，或提供了参数(`project_id`或`image_id`)时，调用此工具

## URL 拆解规则

url的查询参数可能包括：

- `image_id`: 画板id，格式是一串uuid
- `project_id` | `pid`: 项目id，格式是一串uuid
- `team_id` | `tid`: 项目id，格式是一串uuid

## 查找项目

没有 `project_id` 并且有项目名字或特征时可以用 `listTeams` 和 `listTeamProjects` 寻找。如果无法判断所属项目，建议询问。

## 没有目录分组时

项目靠画板位置表达分组时，调用 `getProjectBoardMap`（实验性）获取「区域 → 邻近组 → 行」大纲；自动分组依赖画板摆放是否规范。

## 还原UI

使用 `getDesignVdom` 一次性获取画板的结构，位置和样式+底图。如果只需要部分 VDOM，也可以使用 `runDesignRuntime` 锁定元素后返回 `el.innerHTML`，结果和 `getDesignVdom` 是一样的。

`runDesignRuntime` 的能力非常强大，除了常用 DOM API 之外，还支持获取指定坐标的命中元素；获取元素的边框，按照文本内容查查询等。

如果需要导出切图请使用 `downloadDesignSlice`，将返回原始的切图数据，可能包含透明层。而 `getDesignNodeImage` 是普通的裁剪功能，不推荐用于裁剪图标等需求。

如果你马上需要读取这个图片，推荐使用 `output=image`（或者不指定），`path` 模式推荐在你不需要马上知道图片内容的情况。
