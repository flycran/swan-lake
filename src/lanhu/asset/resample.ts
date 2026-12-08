import sharp from 'sharp';

/** 默认导出倍率：图片输出统一为设计标注的 2x */
export const DEFAULT_SCALE = 2;

/** 兼容旧名：裁剪链路的底图已由 downloadDesignImage 归一化为 2x */
export const SOURCE_SCALE = DEFAULT_SCALE;

/** 可以重采样的位图格式；sharp 的 metadata.format 是唯一判据 */
export const RESAMPLE_FORMATS = ['png', 'jpeg', 'webp'] as const;
export type ResampleFormat = (typeof RESAMPLE_FORMATS)[number];

export interface ImageMetadata {
  format: string;
  width: number;
  height: number;
}

export interface ResampledRaster {
  data: Buffer;
  width: number;
  height: number;
}

/**
 * 用 sharp 读取图片元数据（格式与像素尺寸）。
 *
 * sharp 不认识或无法解码的字节直接抛错，不猜格式、不静默回退。
 */
export async function readImageMetadata(data: Buffer): Promise<ImageMetadata> {
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try {
    meta = await sharp(data).metadata();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`无法读取图片元数据：${reason}`);
  }
  if (!meta.format) throw new Error('无法识别图片格式');
  if (!meta.width || !meta.height) throw new Error('图片尺寸未知');
  return { format: meta.format, width: meta.width, height: meta.height };
}

export function isResampleFormat(format: string): format is ResampleFormat {
  return (RESAMPLE_FORMATS as readonly string[]).includes(format);
}

/**
 * 按目标倍率重采样光栅。
 *
 * scale 是相对设计标注的目标倍率，sourceScale 是原图相对设计标注的实际倍率。
 * 实际缩放系数为 scale / sourceScale；两者相等时直接返回原数据，不做重编码。
 */
export async function resampleRaster(
  data: Buffer,
  scale: number,
  sourceScale: number = SOURCE_SCALE,
): Promise<ResampledRaster> {
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('导出倍率必须为正数');
  if (!Number.isFinite(sourceScale) || sourceScale <= 0) throw new Error('源倍率必须为正数');

  const source = await readImageMetadata(data);

  const factor = scale / sourceScale;
  if (factor === 1) {
    return { data, width: source.width, height: source.height };
  }

  const image = sharp(data);
  const width = Math.max(1, Math.round(source.width * factor));
  const height = Math.max(1, Math.round(source.height * factor));
  const resized = await image.resize({ width, height, fit: 'fill' }).png().toBuffer();
  return { data: resized, width, height };
}
