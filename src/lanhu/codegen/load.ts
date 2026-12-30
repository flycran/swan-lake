/**
 * 读取画板的设计图转代码（DDS）元数据。
 */
import {
  getDesignImageInfoOptions,
  storeSchemaReviseOptions,
} from '../../api/@tanstack/react-query.gen';
import { fetchCodeMetadata } from '../api/fetch';
import { read } from '../api/query-client';

export async function loadCodeMetadata(projectId: string, imageId: string) {
  const imageBody = await read(
    getDesignImageInfoOptions({ query: { project_id: projectId, image_id: imageId } }),
  );
  const image = imageBody.result;
  if (!image.latest_version) throw new Error('设计图缺少 latest_version');

  const reviseBody = await read(
    storeSchemaReviseOptions({ query: { version_id: image.latest_version } }),
  );
  const resourceUrl = reviseBody.data.data_resource_url;
  if (!resourceUrl) {
    throw new Error('画板未开启设计图转代码或当前版本缺少 code 数据地址');
  }

  const metadata = await fetchCodeMetadata(resourceUrl);
  return { image, metadata };
}
