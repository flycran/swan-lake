import sharp from 'sharp';
import { duplicateLayerReason, indexLayerTree, type SketchLayerNode } from '../design/tree';
import { DEFAULT_SCALE, resampleRaster } from './resample';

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

export interface PixelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 按画板相对坐标截取任意矩形；lid 仅用于结果标识 */
export async function cropDesignRect(
  background: CropSource,
  root: Pick<SketchLayerNode, 'left' | 'top' | 'width' | 'height'>,
  rect: { x: number; y: number; width: number; height: number },
  lid: string,
): Promise<CroppedImage> {
  const base = sharp(background);
  const metadata = await base.metadata();
  if (!metadata.width || !metadata.height) throw new Error('底图尺寸未知');

  const pixelRect = designRectToPixelRect(
    root,
    { width: metadata.width as number, height: metadata.height as number },
    {
      x: rect.x - (root.left ?? 0),
      y: rect.y - (root.top ?? 0),
      width: rect.width,
      height: rect.height,
    },
  );
  const data = await base.clone().extract(pixelRect).png().toBuffer();
  return {
    lid,
    data,
    mimeType: 'image/png',
    width: pixelRect.width,
    height: pixelRect.height,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 设计坐标 → 底图像素矩形。
 *
 * 坐标以画板左上角为原点，按底图与画板的尺寸比例换算；越界部分钳制到底图边界。
 */
export function designRectToPixelRect(
  root: Pick<SketchLayerNode, 'width' | 'height'>,
  image: { width: number; height: number },
  rect: { x: number; y: number; width: number; height: number },
): PixelRect {
  const rootWidth = root.width ?? 0;
  const rootHeight = root.height ?? 0;
  if (rootWidth <= 0 || rootHeight <= 0) throw new Error('设计图缺少有效尺寸');

  const scaleX = image.width / rootWidth;
  const scaleY = image.height / rootHeight;
  // 四条边分别取整，避免 x + width 与 round 累积误差
  const left = clamp(Math.round(rect.x * scaleX), 0, image.width);
  const top = clamp(Math.round(rect.y * scaleY), 0, image.height);
  const right = clamp(Math.round((rect.x + rect.width) * scaleX), left, image.width);
  const bottom = clamp(Math.round((rect.y + rect.height) * scaleY), top, image.height);
  if (right <= left || bottom <= top) throw new Error('截取区域超出底图范围');
  return { left, top, width: right - left, height: bottom - top };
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
  scale: number = DEFAULT_SCALE,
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
        const rect = designRectToPixelRect(
          root,
          { width: meta.width as number, height: meta.height as number },
          { x: nodeLeft - rootLeft, y: nodeTop - rootTop, width, height },
        );
        const raw = await base.clone().extract(rect).png().toBuffer();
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
  scale: number = DEFAULT_SCALE,
): Promise<CroppedImage[]> {
  const { images, failures } = await cropLayersBatch(background, root, lids, scale);
  if (failures.length > 0) {
    throw new Error(failures.map(({ lid, reason }) => `${lid}：${reason}`).join('；'));
  }
  return images;
}
