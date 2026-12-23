/**
 * 预览 dev server 的公共路由：图片代理与选择器目录。
 *
 * 各预览只负责自己的业务路由，这里统一挂载所有预览都需要的能力。
 */
import { loadCatalog } from './catalog';
import { handleImage } from './image-proxy';

export const previewRoutes = {
  '/api/image': handleImage,
  async '/api/catalog'() {
    try {
      return Response.json(await loadCatalog());
    } catch (error) {
      console.error('[preview catalog]', error);
      return Response.json({ message: '工作台目录加载失败，详情见服务端日志' }, { status: 500 });
    }
  },
};
