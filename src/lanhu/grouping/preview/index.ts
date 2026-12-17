/**
 * 分组算法可视化 dev server。
 *
 * - `/` 由 Bun dev server 托管 index.html，client.tsx 及其依赖（包括
 *   ../group.ts）都在浏览器端打包，改算法会自动 HMR。
 * - `/api/image` 是内置图片代理：蓝湖封面图有防盗链，这里补 Referer 后转发，
 */

import { handleImage } from '../../preview/image-proxy';
import index from './index.html';

const PORT = Number(process.env.PORT ?? 6174);
const server = Bun.serve({
  port: PORT,
  development: true,
  routes: {
    '/': index,
    '/api/image': handleImage,
  },
});

console.log(`[group-preview] http://127.0.0.1:${server.port}`);
