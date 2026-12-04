# 蓝湖(lanhu)设计图read MCP

用户要求访问蓝湖设计图(https://lanhuapp.com/web/*)，或提供了参数(`project_id`或`image_id`)时，调用此工具

## URL 拆解规则

url的查询参数可能包括：

- `image_id`: 画板id，格式是一串uuid
- `project_id` | `pid`: 项目id，格式是一串uuid

## 查找项目

没有 `project_id` 并且有项目名字或特征时可以用 `listTeams` 和 `listTeamProjects` 寻找。如果无法判断所属项目，建议询问。

## 没有目录分组时

项目靠画板位置表达分组时，调用 `getProjectBoardMap`（实验性）获取「区域 → 邻近组 → 行」大纲；自动分组依赖画板摆放是否规范。
