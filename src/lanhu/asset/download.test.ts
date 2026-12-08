import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// client-config 在模块加载时读取环境变量并创建缓存 fetch，须在 import 前完成注入
const { fetchMock } = vi.hoisted(() => {
  process.env.LANHU_COOKIE ||= 'test-cookie';
  return { fetchMock: vi.fn() };
});

vi.mock('../../utils/cache', () => ({
  createCachedFetch: () => fetchMock,
}));

import { imageContent } from '../../utils/assetOutput';
import {
  downloadAsset,
  downloadDesignImage,
  downloadDesignSlice,
  pickSliceAsset,
  resolveSourceScale,
} from './download';

const pngUrl = 'https://lanhu-oss-2537-2.lanhuapp.com/slice.png';
const svgUrl = 'https://lanhu-oss-2537-2.lanhuapp.com/slice.svg';

/** fetch 收到的形态由 client 实现决定，这里只关心最终请求的 URL */
function requestUrl(): string {
  const input = fetchMock.mock.calls.at(-1)?.[0] as Request | URL | string;
  return input instanceof Request ? input.url : String(input);
}

/** 生成纯色测试位图 */
function image(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: '#ff0000' } })
    .png()
    .toBuffer();
}

async function jpeg(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: '#ff0000' } })
    .jpeg()
    .toBuffer();
}

async function webp(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: '#ff0000' } })
    .webp()
    .toBuffer();
}

function respond(body: Buffer | Uint8Array | string, contentType = 'application/octet-stream') {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : Uint8Array.from(body);
  fetchMock.mockImplementation(
    async () => new Response(bytes, { status: 200, headers: { 'Content-Type': contentType } }),
  );
}

async function size(asset: { data: ArrayBuffer }): Promise<{ width?: number; height?: number }> {
  return await sharp(Buffer.from(asset.data)).metadata();
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(
    async () =>
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      }),
  );
});

describe('downloadAsset', () => {
  it('保留 URL 的查询参数（签名 URL 丢参数即失效）', async () => {
    const url = `${pngUrl}?Expires=1&Signature=x`;

    await downloadAsset(url);

    expect(requestUrl()).toBe(url);
  });

  it('下载结果只有字节与 URL，不读取响应头', async () => {
    fetchMock.mockImplementation(
      async () => new Response(new Uint8Array([1]), { headers: { 'Content-Type': 'text/plain' } }),
    );

    const asset = await downloadAsset(svgUrl);

    expect(asset).toEqual({ data: expect.any(ArrayBuffer), url: svgUrl });
    expect(asset).not.toHaveProperty('mimeType');
    expect(asset).not.toHaveProperty('format');
  });
});

describe('pickSliceAsset', () => {
  it('只返回请求的格式，不存在时返回 null', () => {
    expect(pickSliceAsset({ isNew: true, imageUrl: pngUrl }, 'png')).toEqual({
      url: pngUrl,
      format: 'png',
    });
    expect(pickSliceAsset({ isNew: true, svgUrl }, 'svg')).toEqual({ url: svgUrl, format: 'svg' });
    expect(pickSliceAsset({ isNew: true, svgUrl }, 'png')).toBeNull();
    expect(pickSliceAsset({ isNew: true, imageUrl: pngUrl }, 'svg')).toBeNull();
    expect(pickSliceAsset(undefined)).toBeNull();
  });
});

describe('resolveSourceScale', () => {
  it('按资产像素宽 / 1x 设计宽实测', () => {
    expect(resolveSourceScale({ pixelWidth: 400, designWidth: 100 })).toBe(4);
  });

  it('缺少设计宽或像素宽时报错，不做兜底', () => {
    expect(() => resolveSourceScale({ pixelWidth: 400 })).toThrow('无法确定源倍率');
    expect(() => resolveSourceScale({ designWidth: 100 })).toThrow('无法确定源倍率');
    expect(() => resolveSourceScale({ pixelWidth: 400, designWidth: 0 })).toThrow('无法确定源倍率');
  });
});

describe('downloadDesignImage 默认 2x', () => {
  it('4x 源（400px / 100 设计宽）重采样为 2x', async () => {
    respond(await image(400, 200));

    const asset = await downloadDesignImage(pngUrl, undefined, { designWidth: 100 });

    expect(await size(asset)).toMatchObject({ width: 200, height: 100 });
    expect(asset.format).toBe('png');
    expect(asset.mimeType).toBe('image/png');
  });

  it('1x 源（100px / 100 设计宽）上采样为 2x', async () => {
    respond(await image(100, 50), 'image/png');

    const asset = await downloadDesignImage(pngUrl, undefined, { designWidth: 100 });

    expect(await size(asset)).toMatchObject({ width: 200, height: 100 });
  });

  it('2x 源不重采样，字节不变；错误响应头不影响 mimeType', async () => {
    const source = await image(200, 100);
    respond(source, 'text/plain');

    const asset = await downloadDesignImage(pngUrl, undefined, { designWidth: 100 });

    expect(Buffer.from(asset.data).equals(source)).toBe(true);
    expect(asset.format).toBe('png');
    expect(asset.mimeType).toBe('image/png');
    expect(imageContent(asset)).toEqual({
      type: 'image',
      data: source.toString('base64'),
      mimeType: 'image/png',
    });
  });

  it('2x JPEG 源不重采样时 mimeType 按字节推导为 image/jpeg', async () => {
    const source = await jpeg(200, 100);
    respond(source, 'application/octet-stream');

    const asset = await downloadDesignImage(pngUrl, undefined, { designWidth: 100 });

    expect(Buffer.from(asset.data).equals(source)).toBe(true);
    expect(asset.mimeType).toBe('image/jpeg');
  });

  it('显式 scale=1 从 4x 源得到 1x', async () => {
    respond(await image(400, 200));

    const asset = await downloadDesignImage(pngUrl, 1, { designWidth: 100 });

    expect(await size(asset)).toMatchObject({ width: 100, height: 50 });
  });

  it('显式 scale=3 从 2x 源得到 3x', async () => {
    respond(await image(200, 100));

    const asset = await downloadDesignImage(pngUrl, 3, { designWidth: 100 });

    expect(await size(asset)).toMatchObject({ width: 300, height: 150 });
  });

  it('缺少设计宽时直接报错，不静默兜底', async () => {
    respond(await image(400, 200));

    await expect(downloadDesignImage(pngUrl, undefined, {})).rejects.toThrow('无法确定源倍率');
  });

  it('响应头 application/octet-stream 但字节是 PNG 时仍重采样', async () => {
    respond(await image(400, 200), 'application/octet-stream');

    const asset = await downloadDesignImage(pngUrl, undefined, { designWidth: 100 });

    expect(await size(asset)).toMatchObject({ width: 200, height: 100 });
    expect(asset.mimeType).toBe('image/png');
  });

  it('JPEG 源重采样后标成 image/png，字节也是 PNG', async () => {
    respond(await jpeg(400, 200), 'image/jpeg');

    const asset = await downloadDesignImage(pngUrl, undefined, { designWidth: 100 });

    expect(await size(asset)).toMatchObject({ format: 'png', width: 200, height: 100 });
    expect(asset.mimeType).toBe('image/png');
  });

  it('WEBP 源也能按实测倍率重采样', async () => {
    respond(await webp(400, 200), 'application/octet-stream');

    const asset = await downloadDesignImage(pngUrl, undefined, { designWidth: 100 });

    expect(await size(asset)).toMatchObject({ format: 'png', width: 200, height: 100 });
    expect(asset.mimeType).toBe('image/png');
  });
});

describe('downloadDesignSlice 默认 2x', () => {
  it('按图层标注宽实测倍率：200px / 50 设计宽 = 4x，默认输出 2x', async () => {
    respond(await image(200, 100), 'image/png');

    const asset = await downloadDesignSlice({ isNew: true, imageUrl: pngUrl }, 'png', undefined, {
      designWidth: 50,
    });

    expect(await size(asset)).toMatchObject({ width: 100, height: 50 });
    expect(asset.mimeType).toBe('image/png');
  });

  it('SVG 原样返回：格式来自资源选择，不受 octet-stream 响应头影响', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>';
    respond(svg, 'application/octet-stream');

    const asset = await downloadDesignSlice({ isNew: true, svgUrl }, 'svg', undefined, {
      designWidth: 10,
    });

    expect(Buffer.from(asset.data).toString('utf8')).toBe(svg);
    expect(asset.format).toBe('svg');
    expect(asset.mimeType).toBe('image/svg+xml');
  });

  it('请求的格式不存在时报错，不回退另一种格式', async () => {
    await expect(downloadDesignSlice({ isNew: true, svgUrl }, 'png')).rejects.toThrow(
      '切图缺少 PNG 资源',
    );
    await expect(downloadDesignSlice({ isNew: true, imageUrl: pngUrl }, 'svg')).rejects.toThrow(
      '切图缺少 SVG 资源',
    );
  });

  it('非图片字节抛出带 URL 的错误，不静默回退', async () => {
    respond('not an image at all');

    await expect(downloadDesignImage(pngUrl, undefined, { designWidth: 100 })).rejects.toThrow(
      '资产不是可识别的图片',
    );
  });
});
