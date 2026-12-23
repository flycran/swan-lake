# 代码生成预览

启动：

```bash
bun run preview:codegen
# http://localhost:5183
```

## 选择目标

顶部选择器按「团队 → 项目 → 设计图」选择；也可以在选择器里粘贴蓝湖链接直接定位。

## 对比与操作

- 左侧显示设计图，右侧显示 Codegen 生成的 HTML 渲染，两侧共用同一个视图。
- 通过顶部切换样式输出格式：`CSS`、`内联`、`Tailwind`。
- 滚轮缩放；在设计图面板按住左键拖动平移。
- 代码面板由 `iframe` 承载，需要先按住空格再拖动。
- 点击「适配」让画板完整显示并居中。
- 顶部显示当前缩放比例、画板尺寸或生成错误。

## 深链

页面支持 `?team_id=&project_id=&image_id=&format=`。`format` 可选 `css`、`inline`、`tailwind`，默认为 `css`。
