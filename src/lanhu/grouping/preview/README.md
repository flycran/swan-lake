# 分组算法可视化

通用的「images 列表 → 分组结果」实验台。技术栈与 `playground/` 一致：Bun dev server + React + Konva；UI 使用 Mantine 组件库。

代码位于 `src/lanhu/grouping/`：分组算法和可视化实验台放在一起，`algorithm.ts` 直接 import `../group.ts`。

## 启动

```bash
bun run preview:group
# http://127.0.0.1:6174
```

改算法文件 `src/lanhu/grouping/group.ts` 时，Bun dev server 会热更新页面。

## 输入

侧栏「粘贴 images JSON」支持：

1. `/api/project/images` 完整响应：`{ data: { name, images } }`
2. `{ images }` / `{ data: { images } }`
3. 裸 `images` 数组
4. `{ name, items }`，以及 playground 的 `{ id, x, y, w, h }` 字段

也可以直接 `Ctrl+V` 粘贴 JSON 或导入 `.json` 文件，空数组会被接受。平台不内置示例；初始画布为空，解锁后双击空白处即可从新建节点开始。

## 算法契约

预览平台只认这一层抽象：

```ts
type GroupAlgorithm = (items: readonly ImageSummary[]) => ImageSummary[][];
```

结果是一个**组列表**，每组就是画板数组，不含行列信息。算法内部怎么分行、分列都不会影响可视化层。

核心算法 `src/lanhu/grouping/group.ts` 返回 `GroupedImages[]`；每组额外携带显式网格：

```ts
interface GroupedImages {
  items: ImageSummary[];
  grid: ImageSummary[][][]; // 行 -> 列 -> 同一格节点；空格子是 []
}
```

`algorithm.ts` 是预览平台唯一接入点，只取 `items`。

替换算法：

修改 `algorithm.ts` 里的 `runGroupAlgorithm`，让它 import 并调用新实现即可。平台不提供算法选择器。

> `src/lanhu/grouping/group.ts` 是仓库内的当前实现；替换算法时直接修改 `algorithm.ts` 的 import。

## 画布

- **同一组同色**：组框、组标签、侧栏色块使用同一套稳定色相。
- **组框留白**：组内画板包围盒向外扩 `GROUP_PADDING`（12 设计稿像素）。
- **组标签**：显示「组 N」，保持屏幕字号，不随缩放变小。
- **节点名字**：每个画板显示名字；缩得太小时自动隐藏，避免总览糊成一片，放大后恢复。
- **点击组高亮**：加粗边框、加阴影、降低其他组透明度，并把该组框、组内节点、节点名和组标签整体提升到其他组之上；嵌套或重叠时不会被其他组盖住。
- **锁定节点编辑默认开启**：锁定后节点不可拖动/缩放；画布滚轮缩放、拖拽平移、适应/聚焦始终可用。解锁后可用 8 个控制点拖动/缩放节点，组框会实时跟随节点几何。
- **设计图底图**：节点加载 `url` 字段的封面图，统一走内置 `/api/image` 代理补 `Referer` 绕过防盗链；代理只允许蓝湖/阿里云 OSS 域名。
- **新建节点**：解锁后双击画布空白处，会在鼠标位置居中创建 180×120 的占位节点，并加入 images 数据后重新运行分组算法。
- **删除节点**：解锁后点击选中节点，再用工具栏删除按钮或 `Delete` / `Backspace` 删除；删除会记录到历史并重新运行分组算法。
- **编辑后重算**：拖动或缩放结束会把新的几何提交回 images 数据，随后自动重新运行当前分组算法。
- **历史记录**：工具栏支持撤销 / 重做，快捷键为 `Ctrl/⌘+Z` 和 `Ctrl/⌘+Shift+Z`（或 `Ctrl+Y`）。覆盖新建、删除、拖动、缩放后的分组重算；加载新 images 会清空历史。
- **拖拽对齐辅助线**：接入 Konva 官方 [Snapping & Alignment Guides](https://konvajs.org/docs/sandbox/Objects_Snapping.html) 示例。拖动节点时只吸附其他节点的左边界和上边界，并显示蓝色参考线；不启用中心、右边界、下边界或画布边界吸附。实现基于官方算法，并通过 Konva `dragBoundFunc` 在拖拽写入位置前完成吸附；吸附目标使用设计稿坐标，判定距离固定为 5 个屏幕像素并按当前缩放换算。

## 结构

```txt
src/lanhu/grouping/
  group.ts          当前分组算法
  preview/
    index.ts          Bun dev server + /api/image 图片代理
    index.html        页面入口
    client.tsx        React 挂载 + MantineProvider / Notifications
    App.tsx           侧栏、输入、组列表、工具栏
    GroupBoard.tsx    Konva 画布：底图、组框、标签、命中/高亮
    model.ts          ImageSummary / 算法契约 / 配色 / 包围盒
    algorithm.ts      当前算法唯一接入点（接 ../group.ts）
    history.ts        images 数据的撤销 / 重做历史
    payload.ts        images 响应解析
    styles.css        页面样式
```
