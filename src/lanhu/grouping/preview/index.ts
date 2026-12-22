/**
 * 分组算法可视化 dev server。
 */

import { handleImage } from '../../preview/image-proxy';
import index from './index.html';

const server = Bun.serve({
  port: 6174,
  development: true,
  routes: {
    '/': index,
    '/api/image': handleImage,
  },
});

console.log(`[group-preview] http://127.0.0.1:${server.port}`);
