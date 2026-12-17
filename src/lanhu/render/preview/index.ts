/**
 * Dev 预览服务：bun frontend dev server 托管 index.html（html import 自动打包
 * client.ts 及其依赖并注入 HMR client），管线全部在浏览器端执行。
 */
import { getUpdateCheckResult } from '../../../update-check';
import index from './index.html';

Bun.serve({
  port: 6173,
  // bun dev server：HMR 自动刷新 + 错误 overlay
  development: true,
  routes: {
    '/': index,
    async '/api/update-check'() {
      return Response.json(await getUpdateCheckResult());
    },
  },
});
console.log('[preview] http://localhost:6173');
