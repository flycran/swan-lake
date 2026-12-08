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

/** 下载得到的原始资产：格式来自资源选择结果，MIME 尚未由字节推导 */
export interface AssetDownload {
  data: ArrayBuffer;
  /**
   * 资源选择结果中的格式：切图来自 pickSliceAsset 选中的 ref.format，整图固定 png。
   * 决定工具走图片还是 SVG 源码分支，不依赖响应头。
   */
  format: AssetFormat;
  url: string;
}

export interface DownloadedAsset extends AssetDownload {
  /** MIME 由字节（sharp metadata）推导，是 MCP image block 的必填解码信息 */
  mimeType: string;
}

/** 推断有效源倍率所需的上下文 */
export interface SourceScaleHint {
  /** 该资产对应的 1x 设计尺寸宽度；整图用画板宽，切图用图层标注宽 */
  designWidth?: number;
  /** 设计源文档/版本 meta 的 sliceScale，实测不可用时兜底 */
  sliceScale?: number;
}

/** sharp metadata.format → MIME；MIME 由字节决定，不由响应头决定 */
function mimeFromSharpFormat(format: string): string {
  return format === 'svg' ? 'image/svg+xml' : `image/${format}`;
}

/**
 * 有效源倍率，按可信度取值：
 * 实测（资产像素宽 / 1x 设计尺寸宽）优先，其次 sliceScale，最后默认 2x。
 */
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

/** 下载资产；format 由资源选择结果决定，缺省时按扩展名推断仅用于直接调用 */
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

  // 不读响应头 content-type：蓝湖 OSS 常返回 application/octet-stream，MIME 由字节决定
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

/**
 * 仅位图需要重采样；SVG 等非位图原样返回。
 *
 * 格式与尺寸以 sharp 的 metadata 为唯一事实来源，不信任 content-type：
 * 蓝湖 OSS 常返回 application/octet-stream。按目标倍率 / 有效源倍率换算，
 * 比值为 1 时跳过。
 */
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
  // SVG 走文本链路；mimeType 仍按资源语义写对
  if (asset.format === 'svg') return { ...asset, mimeType: 'image/svg+xml' };
  // 非重采样的位图也要按 sharp 的实际格式给 MIME，不沿用响应头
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
    // resampleRaster 一律输出 PNG；不改标签会得到 PNG 字节 + image/jpeg 头
    mimeType: 'image/png',
  };
}

function stripOssProcess(rawUrl: string): string {
  const url = new URL(rawUrl);
  if (!url.searchParams.has('x-oss-process')) return rawUrl;
  url.searchParams.delete('x-oss-process');
  return url.search ? url.toString() : `${url.origin}${url.pathname}`;
}
