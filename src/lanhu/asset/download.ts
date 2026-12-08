/**
 * 资产下载：把 URL 变成二进制，以及从切图/画板资源里挑选下载地址。
 *
 * 画板信息与设计源解析不属于本模块：调用方复用 getDesignImageInfo、
 * fetchDesignSource、convertDesignSource 得到目标 URL 后再传入。
 */
import { client } from '../../api/client.gen';
import type { SketchImage } from '../design/model';
import { DEFAULT_SCALE, isResampleFormat, readImageMetadata, resampleRaster } from './resample';

export type AssetFormat = 'png' | 'svg';

export interface AssetRef {
  url: string;
  format: AssetFormat;
}

/** 下载得到的原始资产 */
export interface AssetDownload {
  data: ArrayBuffer;
  /** 资产格式：svg 为矢量源码，png 为位图 */
  format: AssetFormat;
  url: string;
}

export interface DownloadedAsset extends AssetDownload {
  /** MIME 类型，由字节内容推导 */
  mimeType: string;
}

/** 推断源倍率所需的上下文 */
export interface SourceScaleHint {
  /** 对应 1x 设计尺寸的宽度（像素） */
  designWidth?: number;
  /** 文档声明的 sliceScale，实测不可用时兜底 */
  sliceScale?: number;
}

/** sharp 格式名到 MIME 的映射 */
function mimeFromSharpFormat(format: string): string {
  return format === 'svg' ? 'image/svg+xml' : `image/${format}`;
}

/** 源倍率：优先按像素宽实测，其次取 sliceScale，最后回退 2x */
export function resolveSourceScale(params: {
  pixelWidth?: number;
  designWidth?: number;
  sliceScale?: number;
}): number {
  const { pixelWidth, designWidth, sliceScale } = params;
  if (
    pixelWidth !== undefined &&
    designWidth !== undefined &&
    Number.isFinite(pixelWidth) &&
    Number.isFinite(designWidth) &&
    pixelWidth > 0 &&
    designWidth > 0
  ) {
    return pixelWidth / designWidth;
  }
  if (sliceScale !== undefined && Number.isFinite(sliceScale) && sliceScale > 0) {
    return sliceScale;
  }
  return DEFAULT_SCALE;
}

/** 下载资产；format 缺省时按 URL 扩展名推断 */
export async function downloadAsset(
  url: string,
  format: AssetFormat = new URL(url).pathname.endsWith('.svg') ? 'svg' : 'png',
): Promise<AssetDownload> {
  const parsed = new URL(url);
  const res = await client.get<ArrayBuffer, unknown, false>({
    security: [{ name: 'Cookie', type: 'apiKey' }],
    url: `${parsed.pathname}${parsed.search}`,
    baseUrl: parsed.origin,
    parseAs: 'arrayBuffer',
  });
  if (res.error) throw new Error(`下载资产失败：${String(res.error)}`);
  if (!(res.data instanceof ArrayBuffer)) throw new Error('资产响应不是二进制数据');

  // 不读响应头 content-type，MIME 由字节解析得出
  return { data: res.data, format, url };
}

/** 切图资源选格式；请求格式缺失时回退另一种 */
export function pickSliceAsset(
  image: SketchImage | undefined,
  format: AssetFormat = 'png',
): AssetRef | null {
  const png = image?.imageUrl ? { url: image.imageUrl, format: 'png' as const } : null;
  const svg = image?.svgUrl ? { url: image.svgUrl, format: 'svg' as const } : null;
  return format === 'png' ? (png ?? svg) : (svg ?? png);
}

/** 画板原图：剥离 OSS 变换参数，得到原始光栅 */
export function pickArtboardAsset(rawUrl: string): AssetRef {
  return { url: stripOssProcess(rawUrl), format: 'png' };
}

/** 下载切图；image 取自转换结果节点的 image 字段 */
export async function downloadDesignSlice(
  image: SketchImage | undefined,
  format: AssetFormat = 'png',
  scale: number = DEFAULT_SCALE,
  hint: SourceScaleHint = {},
): Promise<DownloadedAsset> {
  const ref = pickSliceAsset(image, format);
  if (!ref) throw new Error('切图缺少可用资源');
  return maybeResample(await downloadAsset(ref.url, ref.format), scale, hint);
}

/** 下载设计图（整张画板原图） */
export async function downloadDesignImage(
  url: string,
  scale: number = DEFAULT_SCALE,
  hint: SourceScaleHint = {},
): Promise<DownloadedAsset> {
  const ref = pickArtboardAsset(url);
  return maybeResample(await downloadAsset(ref.url, ref.format), scale, hint);
}

/** 位图按「目标倍率 / 源倍率」重采样；非位图原样返回 */
async function maybeResample(
  asset: AssetDownload,
  scale: number,
  hint: SourceScaleHint,
): Promise<DownloadedAsset> {
  const data = Buffer.from(asset.data);
  let meta: Awaited<ReturnType<typeof readImageMetadata>>;
  try {
    meta = await readImageMetadata(data);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`资产不是可识别的图片：${asset.url}（${reason}）`);
  }
  // SVG 原样返回
  if (asset.format === 'svg') return { ...asset, mimeType: 'image/svg+xml' };
  // 未重采样的位图按实际格式给出 MIME
  if (!isResampleFormat(meta.format)) {
    return { ...asset, mimeType: mimeFromSharpFormat(meta.format) };
  }

  const sourceScale = resolveSourceScale({
    pixelWidth: meta.width,
    designWidth: hint.designWidth,
    sliceScale: hint.sliceScale,
  });
  if (scale === sourceScale) {
    return { ...asset, mimeType: mimeFromSharpFormat(meta.format) };
  }

  const resampled = await resampleRaster(data, scale, sourceScale);
  return {
    ...asset,
    data: resampled.data.buffer.slice(
      resampled.data.byteOffset,
      resampled.data.byteOffset + resampled.data.byteLength,
    ) as ArrayBuffer,
    // 重采样输出 PNG，MIME 同步为 image/png
    mimeType: 'image/png',
  };
}

function stripOssProcess(rawUrl: string): string {
  const url = new URL(rawUrl);
  if (!url.searchParams.has('x-oss-process')) return rawUrl;
  url.searchParams.delete('x-oss-process');
  return url.search ? url.toString() : `${url.origin}${url.pathname}`;
}
