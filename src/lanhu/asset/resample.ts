import sharp from 'sharp';

/** 接口返回的引用光栅与设计标注的倍率关系：原图即 2x */
export const SOURCE_SCALE = 2;

export interface ResampledRaster {
  data: Buffer;
  width: number;
  height: number;
}

/**
 * 按设计倍率重采样光栅。
 *
 * scale 是相对设计标注的倍率，原图已是 2x，因此实际缩放系数为 scale / 2。
 * 2x 直接返回原数据，不做重编码。
 */
export async function resampleRaster(data: Buffer, scale: number): Promise<ResampledRaster> {
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('导出倍率必须为正数');

  const image = sharp(data);
  const meta = await image.metadata();
  if (!meta.width || !meta.height) throw new Error('图片尺寸未知，无法重采样');

  if (scale === SOURCE_SCALE) {
    return { data, width: meta.width, height: meta.height };
  }

  const factor = scale / SOURCE_SCALE;
  const width = Math.max(1, Math.round(meta.width * factor));
  const height = Math.max(1, Math.round(meta.height * factor));
  const resized = await image.resize({ width, height, fit: 'fill' }).png().toBuffer();
  return { data: resized, width, height };
}
