/**
 * 读取画板的设计图转代码（DDS）元数据。
 */
import { getDesignImageInfo, storeSchemaRevise } from '../../api';
import { fetchCodeMetadata } from '../api/fetch';

export async function loadCodeMetadata(projectId: string, imageId: string) {
  const imageResponse = await getDesignImageInfo({
    query: { project_id: projectId, image_id: imageId },
  });
  if (imageResponse.error) {
    throw new Error(`拉取设计图信息失败：${String(imageResponse.error)}`);
  }

  const imageBody = imageResponse.data;
  if (imageBody?.code !== '00000') {
    throw new Error(imageBody?.msg ?? '获取 image 元数据失败');
  }

  const image = imageBody.result;
  if (!image?.latest_version) throw new Error('设计图缺少 latest_version');
  const versionId = image.latest_version;

  const reviseResponse = await storeSchemaRevise({ query: { version_id: versionId } });
  if (reviseResponse.error) {
    throw new Error(`拉取设计图转代码 schema 失败：${String(reviseResponse.error)}`);
  }

  const reviseBody = reviseResponse.data;
  if (reviseBody?.code !== '00000') {
    throw new Error(
      `画板未开启设计图转代码或当前版本不可用：${reviseBody?.msg ?? '获取 code schema 失败'}`,
    );
  }

  const resourceUrl = reviseBody.data?.data_resource_url;
  if (!resourceUrl) {
    throw new Error('画板未开启设计图转代码或当前版本缺少 code 数据地址');
  }

  const metadataResponse = await fetchCodeMetadata(resourceUrl);
  if (metadataResponse.error || !metadataResponse.data) {
    throw new Error(
      `拉取设计图转代码元数据失败：${String(metadataResponse.error ?? '接口未返回数据')}`,
    );
  }

  return { image, metadata: metadataResponse.data };
}
