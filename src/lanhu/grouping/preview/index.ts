/**
 * 分组算法可视化 dev server。
 *
 * - `/` 托管 React 预览页；
 * - `/api/board?project_id=` 返回项目总看板的原始 images 数据；
 * - 图片代理、目录与版本检查来自公共预览路由。
 */
import { listProjectImagesOptions } from '../../../api/@tanstack/react-query.gen';
import { read } from '../../api/query-client';
import { previewRoutes } from '../../preview/server';
import index from './index.html';

const server = Bun.serve({
  port: 5182,
  development: true,
  routes: {
    '/': index,
    async '/api/board'(request) {
      const projectId = new URL(request.url).searchParams.get('project_id')?.trim();
      if (!projectId) return Response.json({ message: '缺少 project_id' }, { status: 400 });

      try {
        const { data } = await read(
          listProjectImagesOptions({
            query: {
              project_id: projectId,
              dds_status: '1',
              position: '1',
              show_cb_src: '1',
              comment: '1',
            },
          }),
        );
        return Response.json({ name: data.name, images: data.images });
      } catch (error) {
        console.error('[group preview]', error);
        return Response.json({ message: '项目画板加载失败，详情见服务端日志' }, { status: 500 });
      }
    },
    ...previewRoutes,
  },
});

console.log(`[分组预览] http://localhost:${server.port}`);
