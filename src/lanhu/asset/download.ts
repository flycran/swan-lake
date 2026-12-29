/**
 * 资产下载：把 URL 变成二进制，以及从切图/画板资源里挑选下载地址。
 *
 * 画板信息与设计源解析不属于本模块：调用方复用 getDesignImageInfo、
 * fetchDesignSource、convertDesignSource 得到目标 URL 后再传入。
 */
import { client } from '../../api/client.gen';
import type { AppMimeType } from '../../utils/assetOutput';
import { isSuccessResult } from '../../utils/request-result-helpers';
import type { SketchImage } from '../design/model';
import {
  DEFAULT_SCALE,
  type ImageMetadata,
  isResampleFormat,
  readImageMetadata,
  resampleRaster,
} from './resample';

export type AssetFormat = 'png' | 'svg';

export interface AssetRef {
  url: string;
  format: AssetFormat;
}

export interface DownloadedAsset extends AssetRef {
  data: ArrayBuffer;
  /** MIME 类型，由字节内容推导 */
  mimeType: AppMimeType;
}

/** 推断源倍率所需的上下文 */
export interface SourceScaleHint {
  /** 对应 1x 设计尺寸的宽度（像素） */
  designWidth?: number;
}

/** sharp 格式名到 MIME 的映射 */
function mimeFromSharpFormat(format: string): AppMimeType {
  return format === 'svg' ? 'image/svg+xml' : `image/${format}`;
}

/** 源倍率：资产像素宽 / 1x 设计宽；任一侧缺失或非法时报错，不做兜底 */
export function resolveSourceScale(params: {
  pixelWidth?: number;
  designWidth?: number;
  url?: string;
}): number {
  const { pixelWidth, designWidth, url } = params;
  const positive = (value?: number): value is number =>
    value !== undefined && Number.isFinite(value) && value > 0;
  if (!positive(pixelWidth) || !positive(designWidth)) {
    const where = url ? `（${url}）` : '';
    throw new Error(
      `无法确定源倍率：资产像素宽 ${String(pixelWidth)}，设计宽 ${String(designWidth)}${where}`,
    );
  }
  return pixelWidth / designWidth;
}

/** 下载资产字节 */
export async function downloadAsset(url: string): Promise<ArrayBuffer> {
  const parsed = new URL(url);
  const res = await client.get<ArrayBuffer, unknown, false>({
    security: [{ name: 'Cookie', type: 'apiKey' }],
    url: `${parsed.pathname}${parsed.search}`,
    baseUrl: parsed.origin,
    parseAs: 'arrayBuffer',
  });
  if (!isSuccessResult(res)) throw new Error(`下载资产失败（${url}）：${String(res.error)}`);
  if (!(res.data instanceof ArrayBuffer)) throw new Error(`资产响应不是二进制数据（${url}）`);

  // 不读响应头 content-type，MIME 由字节解析得出
  return res.data;
}

/** 切图资源选格式；只取请求的格式，不存在时返回 null */
export function pickSliceAsset(
  image: SketchImage | undefined,
  format: AssetFormat,
): AssetRef | null {
  if (format === 'svg') return image?.svgUrl ? { url: image.svgUrl, format: 'svg' } : null;
  return image?.imageUrl ? { url: image.imageUrl, format: 'png' } : null;
}

/** 画板原图：剥离 OSS 变换参数，得到原始光栅 */
export function pickArtboardAsset(rawUrl: string): AssetRef {
  return { url: stripOssProcess(rawUrl), format: 'png' };
}

/** 下载切图；image 取自转换结果节点的 image 字段 */
export async function downloadDesignSlice(
  image: SketchImage | undefined,
  format: AssetFormat = 'png',
  hint: SourceScaleHint = {},
  scale: number = DEFAULT_SCALE,
): Promise<DownloadedAsset> {
  const ref = pickSliceAsset(image, format);
  if (!ref) throw new Error(`切图缺少 ${format === 'svg' ? 'SVG' : 'PNG'} 资源`);
  return maybeResample(await downloadAsset(ref.url), ref, scale, hint);
}

/** 下载设计图（整张画板原图） */
export async function downloadDesignImage(
  url: string,
  hint: SourceScaleHint = {},
  scale: number = DEFAULT_SCALE,
): Promise<DownloadedAsset> {
  const ref = pickArtboardAsset(url);
  return maybeResample(await downloadAsset(ref.url), ref, scale, hint);
}

/** 位图按「目标倍率 / 源倍率」重采样；非位图原样返回 */
async function maybeResample(
  data: ArrayBuffer,
  ref: AssetRef,
  scale: number,
  hint: SourceScaleHint,
): Promise<DownloadedAsset> {
  // SVG 原样返回，不解析字节
  if (ref.format === 'svg') return { ...ref, data, mimeType: 'image/svg+xml' };

  const buffer = Buffer.from(data);
  let meta: ImageMetadata;
  try {
    meta = await readImageMetadata(buffer);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`资产不是可识别的图片：${ref.url}（${reason}）`);
  }
  // 未重采样的位图按实际格式给出 MIME
  if (!isResampleFormat(meta.format)) {
    return { ...ref, data, mimeType: mimeFromSharpFormat(meta.format) };
  }

  const sourceScale = resolveSourceScale({
    pixelWidth: meta.width,
    designWidth: hint.designWidth,
    url: ref.url,
  });
  if (scale === sourceScale) {
    return { ...ref, data, mimeType: mimeFromSharpFormat(meta.format) };
  }

  const resampled = await resampleRaster(buffer, scale, sourceScale);
  return {
    ...ref,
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
