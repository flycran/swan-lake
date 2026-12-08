import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import sharp, { type Metadata } from 'sharp';
import type { PixelRect } from '../asset/crop';

export type { CropInput, CropLength, CropUnit } from './cropInput';

import type { CropInput, CropLength } from './cropInput';

export interface DesignRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RectSize {
  width: number;
  height: number;
}

export interface NormalizedImage {
  data: Buffer;
  format: string;
  width: number;
  height: number;
  warnings: string[];
}

export interface ScreenshotSource extends NormalizedImage {
  source: 'path' | 'base64';
}

export interface RawImage {
  data: Buffer;
  width: number;
  height: number;
}

export interface CompareSizeOptions {
  compareSize: 'auto' | 'design' | 'screenshot';
  aspectMode: 'strict' | 'fill';
  maxComparePixels: number;
}

export interface CompareSizePlan {
  width: number;
  height: number;
  warnings: string[];
}

const MAX_SCREENSHOT_BYTES = 30 * 1024 * 1024;
const MAX_BASE64_CHARS = 40 * 1024 * 1024;
const MAX_INPUT_PIXELS = 40_000_000;
const DECODE_OPTIONS = { failOn: 'error' as const, limitInputPixels: MAX_INPUT_PIXELS };
const ALLOWED_FORMATS = new Set(['png', 'jpeg', 'webp', 'avif', 'gif']);
const MIME_FORMAT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/gif': 'gif',
};
const ASPECT_TOLERANCE = 0.005;

function assertLocalPath(value: string): void {
  // 只拦截 URL scheme；保留 Windows 盘符路径（C:\...）
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || /^file:/i.test(value)) {
    throw new Error('screenshot_path 只支持本地绝对路径，不支持 URL');
  }
}

function assertAllowedPath(filePath: string): void {
  for (const blocked of ['/proc', '/sys', '/dev']) {
    if (filePath === blocked || filePath.startsWith(`${blocked}${path.sep}`)) {
      throw new Error(`不允许读取 ${blocked} 下的文件`);
    }
  }
}

/** 统一 EXIF 方向并校验图片格式；返回可直接用于 extract 的数据 */
export async function normalizeImage(
  data: Buffer,
  declaredMime?: string,
): Promise<NormalizedImage> {
  let meta: Metadata;
  try {
    meta = await sharp(data, DECODE_OPTIONS).metadata();
  } catch (error) {
    throw new Error(`图片无法解码：${error instanceof Error ? error.message : String(error)}`);
  }
  const format = meta.format;
  if (!format || !ALLOWED_FORMATS.has(format)) {
    throw new Error(`不支持的图片格式：${format ?? '未知'}`);
  }
  if (declaredMime) {
    const expected = MIME_FORMAT[declaredMime];
    if (!expected) throw new Error(`不支持的 data URL 类型：${declaredMime}`);
    if (expected !== format) {
      throw new Error(`data URL 声明的 ${declaredMime} 与实际格式 ${format} 不一致`);
    }
  }
  if (!meta.width || !meta.height) throw new Error('图片尺寸未知');

  const warnings: string[] = [];
  if (format === 'gif') warnings.push('GIF 只取第一帧参与对比');

  const orientation = meta.orientation ?? 1;
  if (orientation >= 2 && orientation <= 8) {
    const { data: oriented, info } = await sharp(data, DECODE_OPTIONS)
      .autoOrient()
      .png()
      .toBuffer({ resolveWithObject: true });
    return { data: oriented, format: 'png', width: info.width, height: info.height, warnings };
  }
  return { data, format, width: meta.width, height: meta.height, warnings };
}

function decodeBase64(raw: string): { data: Buffer; declaredMime?: string } {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('screenshot_base64 不能为空');

  let payload = trimmed;
  let declaredMime: string | undefined;
  if (trimmed.toLowerCase().startsWith('data:')) {
    const marker = ';base64,';
    const index = trimmed.toLowerCase().indexOf(marker);
    if (index === -1) throw new Error('data URL 必须使用 base64 编码');
    declaredMime = trimmed.slice(5, index).split(';')[0]?.trim().toLowerCase();
    payload = trimmed.slice(index + marker.length);
  }

  if (payload.length > MAX_BASE64_CHARS) throw new Error('screenshot_base64 超过长度限制');
  if (!/^[A-Za-z0-9+/=\s]*$/.test(payload)) {
    throw new Error('screenshot_base64 不是合法的 base64 数据');
  }
  const data = Buffer.from(payload.replace(/\s+/g, ''), 'base64');
  if (data.length === 0) throw new Error('screenshot_base64 解码后为空');
  return { data, declaredMime };
}

async function readScreenshotPath(filePath: string): Promise<ScreenshotSource> {
  assertLocalPath(filePath);
  if (!path.isAbsolute(filePath)) throw new Error('screenshot_path 必须是绝对路径');
  assertAllowedPath(filePath);

  let resolved: string;
  try {
    resolved = await realpath(filePath);
  } catch {
    throw new Error(`截图文件不存在或不可访问：${filePath}`);
  }
  assertAllowedPath(resolved);
  const info = await stat(resolved);
  if (!info.isFile()) throw new Error('screenshot_path 不是普通文件');
  if (info.size > MAX_SCREENSHOT_BYTES) throw new Error('截图文件超过 30 MiB 限制');

  const image = await normalizeImage(await readFile(resolved));
  return { ...image, source: 'path' };
}

/**
 * 读取待对比截图：本地绝对路径或 base64/data URL，二选一。
 *
 * 不发起网络请求；路径会解析真实路径并限制大小与危险目录。
 */
export async function readScreenshotSource(input: {
  path?: string;
  base64?: string;
}): Promise<ScreenshotSource> {
  if (Boolean(input.path) === Boolean(input.base64)) {
    throw new Error('必须且只能传入 screenshot_path 或 screenshot_base64 之一');
  }
  if (input.path) return readScreenshotPath(input.path);

  const { data, declaredMime } = decodeBase64(input.base64 as string);
  const image = await normalizeImage(data, declaredMime);
  return { ...image, source: 'base64' };
}

/** 解码为 RGBA 原始像素；先裁剪再缩放，尺寸相同时不重采样 */
export async function toRawRgba(
  data: Buffer,
  transform: {
    extract?: PixelRect;
    resize?: RectSize;
    flatten?: string;
  } = {},
): Promise<RawImage> {
  let pipeline = sharp(data, DECODE_OPTIONS);
  if (transform.extract) pipeline = pipeline.extract(transform.extract);
  if (transform.resize) {
    pipeline = pipeline.resize({
      width: transform.resize.width,
      height: transform.resize.height,
      fit: 'fill',
      kernel: 'lanczos3',
    });
  }
  if (transform.flatten) pipeline = pipeline.flatten({ background: transform.flatten });

  const { data: raw, info } = await pipeline
    .ensureAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: raw, width: info.width, height: info.height };
}

/** 统一比例：决定对比画布尺寸，默认不放大任何一方 */
export function resolveCompareSize(
  design: RectSize,
  screenshot: RectSize,
  options: CompareSizeOptions,
): CompareSizePlan {
  if (design.width <= 0 || design.height <= 0 || screenshot.width <= 0 || screenshot.height <= 0) {
    throw new Error('图片尺寸无效');
  }

  const aspectDiff =
    Math.abs(design.width * screenshot.height - screenshot.width * design.height) /
    (design.width * screenshot.height);
  const warnings: string[] = [];

  if (aspectDiff > ASPECT_TOLERANCE) {
    const detail = `设计 ${design.width}x${design.height}，截图 ${screenshot.width}x${screenshot.height}（差 ${(aspectDiff * 100).toFixed(2)}%）`;
    if (options.aspectMode === 'strict') {
      throw new Error(
        `截图与设计图裁剪区宽高比不一致：${detail}。请调整 screenshot_crop / design_crop，或设置 aspect_mode="fill" 强制拉伸。`,
      );
    }
    warnings.push(`宽高比不一致，已按 fill 拉伸：${detail}`);
  }

  let width: number;
  let height: number;
  if (options.compareSize === 'design') {
    width = design.width;
    height = design.height;
  } else if (options.compareSize === 'screenshot') {
    width = screenshot.width;
    height = screenshot.height;
  } else {
    const k = Math.min(1, screenshot.width / design.width, screenshot.height / design.height);
    width = Math.max(1, Math.round(design.width * k));
    height = Math.max(1, Math.round(design.height * k));
  }

  if (options.compareSize === 'design') {
    if (screenshot.width < design.width || screenshot.height < design.height) {
      warnings.push('对比画布会放大部分截图，细字/边缘可能出现插值伪差异');
    }
  } else if (options.compareSize === 'screenshot') {
    if (design.width < screenshot.width || design.height < screenshot.height) {
      warnings.push('对比画布会放大部分设计图，细字/边缘可能出现插值伪差异');
    }
  }

  const area = width * height;
  if (area > options.maxComparePixels) {
    const k = Math.sqrt(options.maxComparePixels / area);
    // 向下取整，确保取整后仍不超过像素上限
    width = Math.max(1, Math.floor(width * k));
    height = Math.max(1, Math.floor(height * k));
    warnings.push(`对比画布超过 ${options.maxComparePixels} 像素，已等比缩小到 ${width}x${height}`);
  }

  return { width, height, warnings };
}

/** 按参照尺寸把 px / percent 长度换算成实际像素；percent 语义为 0-100 */
function resolveCropLength(length: CropLength, base: number): number {
  return length.unit === 'percent' ? (length.value / 100) * base : length.value;
}

/** design_crop → 画板设计坐标；省略时为整张画板 */
export function cropToDesignRect(crop: CropInput | undefined, artboard: RectSize): DesignRect {
  if (!crop) return { x: 0, y: 0, width: artboard.width, height: artboard.height };
  return {
    x: resolveCropLength(crop.x, artboard.width),
    y: resolveCropLength(crop.y, artboard.height),
    width: resolveCropLength(crop.width, artboard.width),
    height: resolveCropLength(crop.height, artboard.height),
  };
}

/** 把设计裁剪矩形钳制到画板内，完全越界时抛错 */
export function clampDesignRect(rect: DesignRect, artboard: RectSize): DesignRect {
  const left = Math.max(0, Math.min(artboard.width, rect.x));
  const top = Math.max(0, Math.min(artboard.height, rect.y));
  const right = Math.max(0, Math.min(artboard.width, rect.x + rect.width));
  const bottom = Math.max(0, Math.min(artboard.height, rect.y + rect.height));
  if (right <= left || bottom <= top) throw new Error('design_crop 超出画板范围');
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** screenshot_crop → 截图像素矩形；省略时为整张截图 */
export function cropToScreenshotRect(crop: CropInput | undefined, image: RectSize): PixelRect {
  if (!crop) return { left: 0, top: 0, width: image.width, height: image.height };

  const x = resolveCropLength(crop.x, image.width);
  const y = resolveCropLength(crop.y, image.height);
  const width = resolveCropLength(crop.width, image.width);
  const height = resolveCropLength(crop.height, image.height);

  const left = Math.round(x);
  const top = Math.round(y);
  const right = Math.round(x + width);
  const bottom = Math.round(y + height);
  if (
    left < 0 ||
    top < 0 ||
    right > image.width ||
    bottom > image.height ||
    right <= left ||
    bottom <= top
  ) {
    throw new Error(`screenshot_crop 超出截图范围：截图 ${image.width}x${image.height}`);
  }
  return { left, top, width: right - left, height: bottom - top };
}

/** 忽略区域：坐标相对 screenshot_crop，映射到对比画布 */
export function mapIgnoreRegions(
  regions: CropInput[],
  screenshotCrop: PixelRect,
  compare: RectSize,
): PixelRect[] {
  return regions.flatMap((region) => {
    const x =
      region.x.unit === 'percent'
        ? (region.x.value / 100) * compare.width
        : (region.x.value / screenshotCrop.width) * compare.width;
    const y =
      region.y.unit === 'percent'
        ? (region.y.value / 100) * compare.height
        : (region.y.value / screenshotCrop.height) * compare.height;
    const width =
      region.width.unit === 'percent'
        ? (region.width.value / 100) * compare.width
        : (region.width.value / screenshotCrop.width) * compare.width;
    const height =
      region.height.unit === 'percent'
        ? (region.height.value / 100) * compare.height
        : (region.height.value / screenshotCrop.height) * compare.height;

    const left = Math.max(0, Math.round(x));
    const top = Math.max(0, Math.round(y));
    const right = Math.min(compare.width, Math.round(x + width));
    const bottom = Math.min(compare.height, Math.round(y + height));
    if (right <= left || bottom <= top) return [];
    return [{ left, top, width: right - left, height: bottom - top }];
  });
}
