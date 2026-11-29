/**
 * 资产下载：把 URL 变成二进制，以及从切图/画板资源里挑选下载地址。
 *
 * 画板信息与设计源解析不属于本模块：调用方复用 getDesignImageInfo、
 * fetchDesignSource、convertDesignSource 得到目标 URL 后再传入。
 */
import { client } from '../../api/client.gen';
import type { SketchImage } from '../design/model';
import { resampleRaster, SOURCE_SCALE } from './resample';

export type AssetFormat = 'png' | 'svg';

export interface AssetRef {
  url: string;
  format: AssetFormat;
}

export interface DownloadedAsset {
  data: ArrayBuffer;
  mimeType: string;
  url: string;
}

const MIME: Record<AssetFormat, string> = {
  png: 'image/png',
  svg: 'image/svg+xml',
};

/** 下载资产 */
export async function downloadAsset(url: string): Promise<DownloadedAsset> {
  const parsed = new URL(url);
  const res = await client.get<ArrayBuffer, unknown, false>({
    security: [{ name: 'Cookie', type: 'apiKey' }],
    url: `${parsed.pathname}${parsed.search}`,
    baseUrl: parsed.origin,
    parseAs: 'arrayBuffer',
  });
  if (res.error) throw new Error(`下载资产失败：${String(res.error)}`);
  if (!(res.data instanceof ArrayBuffer)) throw new Error('资产响应不是二进制数据');

  const contentType = res.response?.headers.get('content-type');
  const fallback = MIME[parsed.pathname.endsWith('.svg') ? 'svg' : 'png'];
  return {
    data: res.data,
    mimeType: contentType?.split(';')[0]?.trim() || fallback,
    url,
  };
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
  scale: number = SOURCE_SCALE,
): Promise<DownloadedAsset> {
  const ref = pickSliceAsset(image, format);
  if (!ref) throw new Error('切图缺少可用资源');
  return maybeResample(await downloadAsset(ref.url), scale);
}

/** 下载设计图（整张画板原图） */
export async function downloadDesignImage(
  url: string,
  scale: number = SOURCE_SCALE,
): Promise<DownloadedAsset> {
  return maybeResample(await downloadAsset(pickArtboardAsset(url).url), scale);
}

/** 仅光栅需要重采样；SVG 是矢量，倍率由使用方决定 */
async function maybeResample(asset: DownloadedAsset, scale: number): Promise<DownloadedAsset> {
  if (asset.mimeType !== 'image/png' || scale === SOURCE_SCALE) return asset;
  const resampled = await resampleRaster(Buffer.from(asset.data), scale);
  return {
    ...asset,
    data: resampled.data.buffer.slice(
      resampled.data.byteOffset,
      resampled.data.byteOffset + resampled.data.byteLength,
    ) as ArrayBuffer,
  };
}

function stripOssProcess(rawUrl: string): string {
  const url = new URL(rawUrl);
  if (!url.searchParams.has('x-oss-process')) return rawUrl;
  url.searchParams.delete('x-oss-process');
  return url.search ? url.toString() : `${url.origin}${url.pathname}`;
}
