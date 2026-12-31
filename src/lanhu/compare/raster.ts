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
  source: 'path' | 'base64' | 'url';
}

export interface RawImage {
  data: Buffer;
  width: number;
  height: number;
}

export interface CompareSizeOptions {
  compareSize: 'auto' | 'design' | 'screenshot';
  maxComparePixels: number;
}

export interface CompareSizePlan {
  /** 两张图统一后的宽度 */
  width: number;
  /** 实际参与对比的高度：两张图缩放后高度的较小值，顶部对齐 */
  height: number;
  /** 设计图按统一宽度缩放后的高度 */
  designHeight: number;
  /** 截图按统一宽度缩放后的高度 */
  screenshotHeight: number;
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

const SCREENSHOT_URL_TIMEOUT_MS = 30_000;
const MAX_SCREENSHOT_REDIRECTS = 3;
/** 默认只允许本机地址，避免 screenshot_url 变成任意地址的 SSRF 入口 */
const DEFAULT_SCREENSHOT_ALLOWLIST = ['localhost', '127.0.0.1', '::1'];
let screenshotAllowlist: string[] = [...DEFAULT_SCREENSHOT_ALLOWLIST];

function normalizeHost(value: string): string {
  const host = value.trim().toLowerCase();
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

/**
 * 设置 screenshot_url 允许访问的域名/IP 白名单（逗号分隔）。
 * 传 `*` 表示全部放行（不推荐）；不传或传空时恢复默认的本地白名单。
 */
export function configureScreenshotAllowlist(raw?: string): void {
  const entries = (raw ?? '').split(',').map(normalizeHost).filter(Boolean);
  screenshotAllowlist = entries.length > 0 ? entries : [...DEFAULT_SCREENSHOT_ALLOWLIST];
}

function assertAllowedScreenshotHost(hostname: string): void {
  const host = normalizeHost(hostname);
  if (screenshotAllowlist.some((entry) => entry === '*' || entry === host)) return;
  throw new Error(
    `screenshot_url 不允许访问主机 ${hostname}：默认只允许本机，可用 --screenshot-allow 配置域名/IP 白名单（* 表示全部放行）`,
  );
}

function isRedirect(status: number): boolean {
  return status >= 300 && status < 400;
}

/** 读取待对比截图：本地绝对路径、base64/data URL 或 http(s) 图片地址，三选一 */
export async function readScreenshotSource(input: {
  path?: string;
  base64?: string;
  url?: string;
}): Promise<ScreenshotSource> {
  const provided = [input.path, input.base64, input.url].filter(Boolean).length;
  if (provided !== 1) {
    throw new Error('必须且只能传入 screenshot_path、screenshot_base64 或 screenshot_url 之一');
  }
  if (input.path) return readScreenshotPath(input.path);
  if (input.url) return readScreenshotUrl(input.url);

  const { data, declaredMime } = decodeBase64(input.base64 as string);
  const image = await normalizeImage(data, declaredMime);
  return { ...image, source: 'base64' };
}

/** 校验协议与主机白名单；跟随重定向时逐跳重新校验 */
async function fetchScreenshot(url: URL): Promise<Response> {
  const signal = AbortSignal.timeout(SCREENSHOT_URL_TIMEOUT_MS);
  for (let hop = 0; hop <= MAX_SCREENSHOT_REDIRECTS; hop++) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('screenshot_url 只支持 http/https 协议');
    }
    assertAllowedScreenshotHost(url.hostname);

    let response: Response;
    try {
      response = await fetch(url, { signal, redirect: 'manual' });
    } catch (error) {
      throw new Error(`下载截图失败：${error instanceof Error ? error.message : String(error)}`);
    }
    if (!isRedirect(response.status)) return response;

    const location = response.headers.get('location');
    if (!location) return response;
    await response.body?.cancel();
    try {
      url = new URL(location, url);
    } catch {
      throw new Error(`下载截图失败：重定向地址不合法：${location}`);
    }
  }
  throw new Error(`下载截图失败：重定向超过 ${MAX_SCREENSHOT_REDIRECTS} 次`);
}

/**
 * 下载远程截图到内存并解码：只接受 http/https，响应大小受限，不写入磁盘。
 */
async function readScreenshotUrl(rawUrl: string): Promise<ScreenshotSource> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`screenshot_url 不是合法 URL：${rawUrl}`);
  }

  const response = await fetchScreenshot(url);
  if (!response.ok) throw new Error(`下载截图失败（HTTP ${response.status}）：${rawUrl}`);

  const data = await readLimitedBody(response, MAX_SCREENSHOT_BYTES);
  const image = await normalizeImage(data);
  return { ...image, source: 'url' };
}

/** 读取响应体，超过上限立即中止 */
async function readLimitedBody(response: Response, maxBytes: number): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);

  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error(`截图超过 ${Math.round(maxBytes / 1024 / 1024)} MiB 限制`);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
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

/**
 * 统一宽度：两张图缩放到同一宽度（各自按自己的宽高比缩放，不拉伸），顶部对齐后
 * 取较小的缩放高度作为对比画布，超出的底部不参与对比。
 */
export function resolveCompareSize(
  design: RectSize,
  screenshot: RectSize,
  options: CompareSizeOptions,
): CompareSizePlan {
  if (design.width <= 0 || design.height <= 0 || screenshot.width <= 0 || screenshot.height <= 0) {
    throw new Error('图片尺寸无效');
  }

  const scaledHeights = (width: number) => ({
    designHeight: Math.max(1, Math.round((design.height * width) / design.width)),
    screenshotHeight: Math.max(1, Math.round((screenshot.height * width) / screenshot.width)),
  });
  const basisWidth =
    options.compareSize === 'design'
      ? design.width
      : options.compareSize === 'screenshot'
        ? screenshot.width
        : Math.min(design.width, screenshot.width);

  const warnings: string[] = [];
  if (design.width !== screenshot.width) {
    const k = basisWidth / design.width;
    warnings.push(
      `截图宽度 ${screenshot.width} 与设计裁剪区宽度 ${design.width} 不一致，已按宽度对齐（设计 ${k.toFixed(2)}x、截图 ${(basisWidth / screenshot.width).toFixed(2)}x）；推荐传入与设计图等宽的截图`,
    );
  }

  const upscaled = [
    ...(basisWidth > design.width ? ['设计图'] : []),
    ...(basisWidth > screenshot.width ? ['截图'] : []),
  ];
  if (upscaled.length > 0) {
    warnings.push(
      `对比宽度 ${basisWidth} 大于${upscaled.join('与')}宽度，放大后细字/边缘可能出现插值伪差异`,
    );
  }

  let width = basisWidth;
  let heights = scaledHeights(width);
  let height = Math.min(heights.designHeight, heights.screenshotHeight);

  if (width * height > options.maxComparePixels) {
    const k = Math.sqrt(options.maxComparePixels / (width * height));
    // 向下取整，确保取整后仍不超过像素上限
    width = Math.max(1, Math.floor(width * k));
    heights = scaledHeights(width);
    height = Math.min(heights.designHeight, heights.screenshotHeight);
    while (width > 1 && width * height > options.maxComparePixels) {
      width -= 1;
      heights = scaledHeights(width);
      height = Math.min(heights.designHeight, heights.screenshotHeight);
    }
    warnings.push(`对比画布超过 ${options.maxComparePixels} 像素，已等比缩小到 ${width}x${height}`);
  }

  if (heights.designHeight !== heights.screenshotHeight) {
    const longer = heights.designHeight > heights.screenshotHeight ? '设计图' : '截图';
    const cut = Math.abs(heights.designHeight - heights.screenshotHeight);
    warnings.push(
      `宽度对齐后高度不一致（设计 ${heights.designHeight}、截图 ${heights.screenshotHeight}），仅对比顶部 ${height}px；${longer}底部 ${cut}px 未参与对比`,
    );
  }

  return {
    width,
    height,
    designHeight: heights.designHeight,
    screenshotHeight: heights.screenshotHeight,
    warnings,
  };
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

/** 忽略区域：坐标相对 screenshot_crop，按统一宽度缩放映射到对比画布 */
export function mapIgnoreRegions(
  regions: CropInput[],
  screenshotCrop: PixelRect,
  compare: RectSize,
): PixelRect[] {
  const scale = compare.width / screenshotCrop.width;
  // 截图缩放后的整体尺寸；对比画布可能比它矮，底部由下面的钳制裁掉
  const scaledShot = { width: compare.width, height: screenshotCrop.height * scale };
  const resolve = (length: CropLength, base: number) =>
    length.unit === 'percent' ? (length.value / 100) * base : length.value * scale;

  return regions.flatMap((region) => {
    const x = resolve(region.x, scaledShot.width);
    const y = resolve(region.y, scaledShot.height);
    const width = resolve(region.width, scaledShot.width);
    const height = resolve(region.height, scaledShot.height);

    const left = Math.max(0, Math.round(x));
    const top = Math.max(0, Math.round(y));
    const right = Math.min(compare.width, Math.round(x + width));
    const bottom = Math.min(compare.height, Math.round(y + height));
    if (right <= left || bottom <= top) return [];
    return [{ left, top, width: right - left, height: bottom - top }];
  });
}

/** 取顶部若干行；用于把两张图裁到公共高度 */
export function cropTopRows(image: RawImage, height: number): RawImage {
  if (image.height === height) return image;
  if (height <= 0 || height > image.height) throw new Error(`裁剪高度 ${height} 超出图片范围`);
  const rowBytes = image.width * 4;
  return {
    data: image.data.subarray(0, rowBytes * height),
    width: image.width,
    height,
  };
}
