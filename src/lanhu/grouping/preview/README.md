# 分组算法可视化实验台

`getProjectBoardMap` 的分组算法（`src/lanhu/grouping/group.ts`）的本地实验台：从侧栏选择蓝湖项目，直接拉取项目总看板并在画布上看分组结果，拖动、新增、删除节点后实时重算。调算法时用它，比反复跑测试或调线上项目快得多。

## 启动

```bash
bun run preview:group
# http://localhost:5182
```

改 `group.ts` 时 dev server 会热更新页面。

## 输入

侧栏顶部的项目选择器（基于公共 `TargetSelector`）按「团队 → 项目」逐级选择，选中项目后由 `/api/board` 调用蓝湖 `/api/project/images` 拉取总看板数据。也可以在选择器搜索框里粘贴蓝湖链接，从 query 的 `project_id` 定位；页面支持 `?project_id=` 深链，URL 同步由公共 `useQueryParam` 处理。

节点通过内置 `/api/image` 代理加载封面图（补 `Referer` 绕过防盗链，只允许蓝湖 / 阿里云 OSS 域名）。

## 画布操作

- 默认锁定节点：只能缩放、平移、点击组高亮。解锁后可拖动 / 缩放节点、双击空白处新建节点、`Delete` 删除节点。
- 任何几何修改都会提交回 images 数据并重新运行分组算法，组框实时跟随。
- 支持撤销 / 重做（`Ctrl/⌘+Z`、`Ctrl/⌘+Shift+Z`），加载新 images 会清空历史。
- 拖动时吸附其它节点的左边界和上边界（5 屏幕像素），只显示对齐参考线。

## 接入新算法

实验台只认一层抽象：

```ts
type GroupAlgorithm = (items: readonly ImageSummary[]) => ImageSummary[][];
```

结果是一个组列表，每组是画板数组；算法内部分行列的方式不影响可视化层。`algorithm.ts` 是唯一接入点，当前直接调用 `../group.ts` 的 `runGroupAlgorithm` 并取 `items`。替换算法时改这个文件的 import 即可，平台不提供算法选择器。

## 结构

```txt
src/lanhu/grouping/
  group.ts          当前分组算法
  preview/
    index.ts          Bun dev server + /api/board 项目总看板
    App.tsx           侧栏、选择器、组列表、工具栏
    GroupBoard.tsx    Konva 画布：底图、组框、标签、命中/高亮
    model.ts          ImageSummary / 算法契约 / 配色 / 包围盒
    algorithm.ts      当前算法唯一接入点
    history.ts        撤销 / 重做历史
    payload.ts        images 响应解析
```
