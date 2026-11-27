/**
 * Dev 预览服务：bun frontend dev server 托管 index.html（html import 自动打包
 * client.ts 及其依赖并注入 HMR client），管线全部在浏览器端执行。
 *
 * `development: true` 开启 HMR：client 依赖图谱（转换器/树/虚拟 DOM/渲染/mock）
 * 任一模块变化自动 reload 页面，无需手搓轮询。server 自身代码变化配合
 * `bun --hot` 热替换 handler。
 *
 * 运行：bun --hot src/lanhu/engine/preview/index.ts
 */
import index from './index.html';

Bun.serve({
  port: 6173,
  // bun dev server：HMR 自动刷新 + 错误 overlay
  development: true,
  routes: {
    '/': index,
  },
});
console.log('[preview] http://localhost:6173');
