/**
 * 像素指标：参考图与产物截图的视觉差异。
 *
 * SSIM、差异像素、颜色直方图分别交给 ssim.js、pixelmatch、sharp.stats；
 * 这里只负责对齐尺寸、切块和归一化。
 */

import pixelmatch from 'pixelmatch';
import sharp from 'sharp';
import { ssim as computeSsim } from 'ssim.js';
import type { PixelMetrics } from '../types';

interface RgbaImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** 读取图片并规整到用例尺寸；尺寸不一致时像素对比无意义 */
async function loadRgba(file: string, width: number, height: number): Promise<RgbaImage> {
  const { data, info } = await sharp(file)
    .resize(width, height, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data), width: info.width, height: info.height };
}

function crop(image: RgbaImage, x0: number, y0: number, x1: number, y1: number): RgbaImage {
  const width = x1 - x0;
  const height = y1 - y0;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const start = ((y0 + y) * image.width + x0) * 4;
    data.set(image.data.subarray(start, start + width * 4), y * width * 4);
  }
  return { data, width, height };
}

function ssimOf(a: RgbaImage, b: RgbaImage): number {
  return computeSsim(a, b, { downsample: 'fast' }).mssim;
}

/** 均分网格后取最差块，用于定位局部错位 */
function blockStats(a: RgbaImage, b: RgbaImage, grid = 8): { worst: number; mean: number } {
  let worst = 1;
  let sum = 0;
  let count = 0;

  for (let by = 0; by < grid; by++) {
    const y0 = Math.floor((by * b.height) / grid);
    const y1 = Math.floor(((by + 1) * b.height) / grid);
    if (y1 <= y0) continue;
    for (let bx = 0; bx < grid; bx++) {
      const x0 = Math.floor((bx * b.width) / grid);
      const x1 = Math.floor(((bx + 1) * b.width) / grid);
      if (x1 <= x0) continue;
      const value = ssimOf(crop(a, x0, y0, x1, y1), crop(b, x0, y0, x1, y1));
      if (value < worst) worst = value;
      sum += value;
      count++;
    }
  }

  return count === 0 ? { worst: 1, mean: 1 } : { worst, mean: sum / count };
}

/** 缩略到 16×16 后逐像素比较颜色，保留空间分布 */
async function colorSimilarity(pathA: string, pathB: string): Promise<number> {
  const [a, b] = await Promise.all([
    sharp(pathA).resize(16, 16, { fit: 'fill' }).removeAlpha().raw().toBuffer(),
    sharp(pathB).resize(16, 16, { fit: 'fill' }).removeAlpha().raw().toBuffer(),
  ]);

  const length = Math.min(a.length, b.length);
  if (length === 0) return 0;

  let distance = 0;
  for (let i = 0; i < length; i++) {
    distance += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  }
  return Math.max(0, 1 - distance / (length * 255));
}

function pixelDiff(a: RgbaImage, b: RgbaImage): number {
  const total = a.width * a.height;
  if (total === 0) return 0;
  const count = pixelmatch(a.data, b.data, undefined, a.width, a.height, {
    threshold: 0.1,
    includeAA: true,
  });
  return count / total;
}

export async function compareImages(
  referencePath: string,
  actualPath: string,
  width: number,
  height: number,
): Promise<PixelMetrics> {
  const [reference, actual] = await Promise.all([
    loadRgba(referencePath, width, height),
    loadRgba(actualPath, width, height),
  ]);

  const { worst, mean } = blockStats(reference, actual);

  return {
    ssim: clamp01(ssimOf(reference, actual)),
    blockWorst: clamp01(worst),
    blockMean: clamp01(mean),
    colorSimilarity: clamp01(await colorSimilarity(referencePath, actualPath)),
    pixelDiffRatio: clamp01(pixelDiff(reference, actual)),
  };
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}
