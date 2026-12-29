/**
 * 读取画板的设计图转代码（DDS）元数据。
 */
import { getDesignImageInfo, storeSchemaRevise } from '../../api';
import { isBusinessSuccess, isSuccessResult } from '../../utils/request-result-helpers';
import { fetchCodeMetadata } from '../api/fetch';

export async function loadCodeMetadata(projectId: string, imageId: string) {
  const imageResponse = await getDesignImageInfo({
    query: { project_id: projectId, image_id: imageId },
  });
  if (!isSuccessResult(imageResponse)) {
    throw new Error(`拉取设计图信息失败：${String(imageResponse.error)}`);
  }

  const imageBody = imageResponse.data;
  const imageMsg = imageBody.msg;
  if (!isBusinessSuccess(imageBody)) {
    throw new Error(imageMsg || '获取 image 元数据失败');
  }

  const image = imageBody.result;
  if (!image.latest_version) throw new Error('设计图缺少 latest_version');
  const versionId = image.latest_version;

  const reviseResponse = await storeSchemaRevise({ query: { version_id: versionId } });
  if (!isSuccessResult(reviseResponse)) {
    throw new Error(`拉取设计图转代码 schema 失败：${String(reviseResponse.error)}`);
  }

  const reviseBody = reviseResponse.data;
  const reviseMsg = reviseBody.msg;
  if (!isBusinessSuccess(reviseBody)) {
    throw new Error(
      `画板未开启设计图转代码或当前版本不可用：${reviseMsg || '获取 code schema 失败'}`,
    );
  }

  const resourceUrl = reviseBody.data.data_resource_url;
  if (!resourceUrl) {
    throw new Error('画板未开启设计图转代码或当前版本缺少 code 数据地址');
  }

  const metadataResponse = await fetchCodeMetadata(resourceUrl);
  if (!isSuccessResult(metadataResponse)) {
    throw new Error(`拉取设计图转代码元数据失败：${String(metadataResponse.error)}`);
  }

  return { image, metadata: metadataResponse.data };
}
