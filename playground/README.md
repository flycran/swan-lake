# 布局划分实验台

React + Konva 版本的布局算法实验台。

## 启动

```bash
bun install
bun run dev
# http://127.0.0.1:4173
```

## 功能

- 选择内置样本
- 粘贴 `/api/project/images` 完整响应、`data.images`、`images` 数组或 `{ name, items }`
- 页面任意位置 `Ctrl+V` 自动尝试渲染 JSON
- 画板名称优先显示 `name`，没有则显示 `id`
- 拖动矩形移动
- 点击矩形后用 8 个控制点缩放
- 默认 10px 网格吸附，可选 10/20/50/100px
- 行容差默认 6px、垂直系数默认 0.6，用于吸收真实数据里的微小 y 偏差
- 同一 y 层相邻画板间距超过“前一个画板宽度”时，自动拆成不同行
- `Alt` 精细移动/缩放
- 滚轮缩放，拖动空白处平移
- 同一行使用稳定随机色，方便看行分组
- 分行完成后再做视觉分块，每个块用浅色虚线框标出
- 分块按 row unit 的二维空白距离聚类：水平、垂直都足够近才算同一块；水平阈值 0 = 自动（行内常规间距 2 倍，或画板宽度 25%）
- 实时更新行、列、行下列和 JSON
- 导出/导入 JSON

## 测试

```bash
bun test
```

## 结构

```txt
src/layout.ts            行列划分算法
src/images-payload.ts    images 响应解析
src/samples.ts           内置样本
src/KonvaBoard.tsx       Konva 画布
src/App.tsx              React UI
server.ts                Bun 开发服务器
```
