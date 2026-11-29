/**
 * 画板定位：image_id 优先；缺失时按名称在项目画板列表中唯一匹配。
 */
import { listProjectImages } from '../api';
import { isBusinessSuccess, isFailureResult } from './request-result-helpers';

export interface ImageTarget {
  imageId: string;
  name?: string;
}

export interface ImageCandidate {
  id: string;
  name: string;
}

/** 按名称定位画板命中多个时抛出，候选清单随异常返回给调用方 */
export class DuplicateImageNameError extends Error {
  readonly candidates: ImageCandidate[];

  constructor(name: string, candidates: ImageCandidate[]) {
    const list = candidates.map((candidate) => `- ${candidate.name}（${candidate.id}）`).join('\n');
    super(
      `画板名称不唯一：${name}（${candidates.length} 个匹配）。请从以下画板中选择并传入 image_id：\n${list}`,
    );
    this.name = 'DuplicateImageNameError';
    this.candidates = candidates;
  }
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
    throw new DuplicateImageNameError(
      params.name,
      matches.map((image) => ({ id: image.id, name: image.name })),
    );
  }
  const image = matches[0] as (typeof matches)[number];
  return { imageId: image.id, name: image.name };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
