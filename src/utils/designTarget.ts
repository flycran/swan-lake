/**
 * 画板定位：image_id 优先；缺失时按名称在项目画板列表中唯一匹配。
 */
import { listProjectImages } from '../api';
import { isBusinessSuccess, isFailureResult } from './request-result-helpers';

export interface ImageTarget {
  imageId: string;
  name?: string;
}

export async function resolveImageTarget(params: {
  project_id: string;
  image_id?: string;
  name?: string;
}): Promise<ImageTarget> {
  if (params.image_id) return { imageId: params.image_id };
  if (!params.name) throw new Error('必须传入 image_id 或 name');

  const res = await listProjectImages({ query: { project_id: params.project_id } });
  if (isFailureResult(res)) throw new Error(String(res.error));
  if (!isBusinessSuccess(res)) throw new Error(res.data.msg);

  const matches = res.data.data.images.filter((image) => image.name === params.name);
  if (matches.length === 0) throw new Error(`未找到画板：${params.name}`);
  if (matches.length > 1) {
    throw new Error(`画板名称不唯一：${params.name}（${matches.length} 个匹配），请改用 image_id`);
  }
  const image = matches[0] as (typeof matches)[number];
  return { imageId: image.id, name: image.name };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
