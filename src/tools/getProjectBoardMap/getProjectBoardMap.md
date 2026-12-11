【实验性】生成项目总看板 Mermaid flowchart，表达「分组 → 行 → item」；分组接口分支将全部 images 减去 project_sectors 已引用 id 后推导出的「未分组」，也作为普通分组输出。

默认 `grouping=sector` 使用分组接口 project_sectors；`grouping=visual` 按画板坐标直接聚成具体分组。文字卡片、链接卡片与设计画板都来自 images：文字卡片解析 `type=card` 与 layout_data，链接卡片解析 `sub_type=card_link` 与 layout_data 中的目标链接/标题/描述。

默认同时读取 `multi_info` 的连线与评论锚点。连线只表达两端存在某种关联（可能表示下一步，也可能是普通关联），不预设语义；连线可跨分组。`resource_type=3` 输出为画板注释，`resource_type=7` 输出为游离注释。
