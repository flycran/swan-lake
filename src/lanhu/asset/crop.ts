import sharp from 'sharp';
import { duplicateLayerReason, indexLayerTree, type SketchLayerNode } from '../design/tree';
import { resampleRaster, SOURCE_SCALE } from './resample';

export type CropSource = string | Buffer | Uint8Array;

export interface CroppedImage {
  lid: string;
  data: Buffer;
  mimeType: 'image/png';
  width: number;
  height: number;
}

export interface CropFailure {
  lid: string;
  reason: string;
}

export interface CropResult {
  images: CroppedImage[];
  failures: CropFailure[];
}

/**
 * 按图层 id 从底图并行截取，失败按图层隔离。
 *
 * 越界部分按底图边界裁剪。
 */
export async function cropLayersBatch(
  background: CropSource,
  root: SketchLayerNode,
  lids: string[],
  scale: number = SOURCE_SCALE,
): Promise<CropResult> {
  const rootWidth = root.width ?? 0;
  const rootHeight = root.height ?? 0;
  if (rootWidth <= 0 || rootHeight <= 0) throw new Error('设计图缺少有效尺寸');

  const { byId, duplicated } = indexLayerTree(root);

  const base = sharp(background);
  const meta = await base.metadata();
  if (!meta.width || !meta.height) throw new Error('底图尺寸未知');

  const rootLeft = root.left ?? 0;
  const rootTop = root.top ?? 0;
  // 设计坐标 → 底图像素：元素相对设计图的百分比 × 底图尺寸
  const scaleX = meta.width / rootWidth;
  const scaleY = meta.height / rootHeight;

  const results = await Promise.all(
    lids.map(async (lid): Promise<{ image: CroppedImage } | { failure: CropFailure }> => {
      try {
        // 只有被请求的重复 id 才有歧义；画板里存在重复但不涉及本次请求时不影响调用
        if (duplicated.has(lid)) throw new Error(duplicateLayerReason());
        const node = byId.get(lid);
        if (!node) throw new Error('未找到图层');

        const width = node.width ?? 0;
        const height = node.height ?? 0;
        if (width <= 0 || height <= 0) throw new Error('图层缺少有效尺寸');

        const nodeLeft = node.left ?? 0;
        const nodeTop = node.top ?? 0;
        const left = Math.max(0, Math.round((nodeLeft - rootLeft) * scaleX));
        const top = Math.max(0, Math.round((nodeTop - rootTop) * scaleY));
        const right = Math.min(
          meta.width as number,
          Math.round((nodeLeft - rootLeft + width) * scaleX),
        );
        const bottom = Math.min(
          meta.height as number,
          Math.round((nodeTop - rootTop + height) * scaleY),
        );
        if (right <= left || bottom <= top) throw new Error('截取区域超出底图范围');

        const raw = await base
          .clone()
          .extract({ left, top, width: right - left, height: bottom - top })
          .png()
          .toBuffer();
        const resampled = await resampleRaster(raw, scale);

        return {
          image: {
            lid,
            data: resampled.data,
            mimeType: 'image/png' as const,
            width: resampled.width,
            height: resampled.height,
          },
        };
      } catch (error) {
        return {
          failure: {
            lid,
            reason: error instanceof Error ? error.message : String(error),
          },
        };
      }
    }),
  );

  const images: CroppedImage[] = [];
  const failures: CropFailure[] = [];
  for (const result of results) {
    if ('image' in result) images.push(result.image);
    else failures.push(result.failure);
  }
  return { images, failures };
}

/** 严格模式：任一图层失败即抛错 */
export async function cropLayers(
  background: CropSource,
  root: SketchLayerNode,
  lids: string[],
  scale: number = SOURCE_SCALE,
): Promise<CroppedImage[]> {
  const { images, failures } = await cropLayersBatch(background, root, lids, scale);
  if (failures.length > 0) {
    throw new Error(failures.map(({ lid, reason }) => `${lid}：${reason}`).join('；'));
  }
  return images;
}
