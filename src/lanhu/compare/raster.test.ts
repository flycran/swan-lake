import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cropSchema } from './cropInput';
import {
  clampDesignRect,
  configureScreenshotAllowlist,
  cropToDesignRect,
  cropTopRows,
  cropToScreenshotRect,
  mapIgnoreRegions,
  normalizeImage,
  readScreenshotSource,
  resolveCompareSize,
  toRawRgba,
} from './raster';

const tempDirs: string[] = [];

async function solidPng(
  width: number,
  height: number,
  color = { r: 255, g: 255, b: 255, alpha: 1 },
): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: color } })
    .png()
    .toBuffer();
}

async function twoColorPng(width: number, height: number): Promise<Buffer> {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const left = x < width / 2;
      data[index] = left ? 255 : 0;
      data[index + 1] = 0;
      data[index + 2] = left ? 0 : 255;
      data[index + 3] = 255;
    }
  }
  return sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'swan-lake-compare-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.unstubAllGlobals();
  configureScreenshotAllowlist();
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('readScreenshotSource', () => {
  it('读取裸 base64', async () => {
    const png = await solidPng(10, 20);
    const source = await readScreenshotSource({ base64: png.toString('base64') });

    expect(source).toMatchObject({ width: 10, height: 20, format: 'png', source: 'base64' });
  });

  it('读取 data URL', async () => {
    const png = await solidPng(8, 6);
    const source = await readScreenshotSource({
      base64: `data:image/png;base64,${png.toString('base64')}`,
    });

    expect(source).toMatchObject({ width: 8, height: 6, format: 'png' });
  });

  it('读取本地绝对路径', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'shot.png');
    await writeFile(filePath, await solidPng(4, 5));

    const source = await readScreenshotSource({ path: filePath });

    expect(source).toMatchObject({ width: 4, height: 5, source: 'path' });
  });

  it('拒绝非绝对路径', async () => {
    await expect(readScreenshotSource({ path: 'relative.png' })).rejects.toThrow('绝对路径');
  });

  it('拒绝 URL', async () => {
    await expect(readScreenshotSource({ path: 'https://example.com/shot.png' })).rejects.toThrow(
      '不支持 URL',
    );
  });

  it('拒绝目录', async () => {
    await expect(readScreenshotSource({ path: tmpdir() })).rejects.toThrow('不是普通文件');
  });

  it('文件不存在时报错', async () => {
    const dir = await makeTempDir();
    await expect(readScreenshotSource({ path: path.join(dir, 'missing.png') })).rejects.toThrow(
      '不存在',
    );
  });

  it('拒绝同时传 path 和 base64', async () => {
    await expect(readScreenshotSource({ path: '/tmp/a.png', base64: 'aGVsbG8=' })).rejects.toThrow(
      '只能传入',
    );
  });

  it('拒绝都不传', async () => {
    await expect(readScreenshotSource({})).rejects.toThrow('只能传入');
  });

  it('拒绝 data URL 声明格式与实际不一致', async () => {
    const png = await solidPng(4, 4);
    await expect(
      readScreenshotSource({ base64: `data:image/jpeg;base64,${png.toString('base64')}` }),
    ).rejects.toThrow('不一致');
  });

  it('拒绝损坏图片', async () => {
    const base64 = Buffer.from('not an image').toString('base64');
    await expect(readScreenshotSource({ base64 })).rejects.toThrow();
  });

  it('读取 http(s) 图片地址，不落盘', async () => {
    configureScreenshotAllowlist('127.0.0.1');
    const png = await solidPng(6, 7);
    const fetchMock = vi.fn(async () => new Response(new Uint8Array(png)));
    vi.stubGlobal('fetch', fetchMock);

    const source = await readScreenshotSource({ url: 'http://127.0.0.1/shot.png' });

    expect(fetchMock).toHaveBeenCalledWith(
      new URL('http://127.0.0.1/shot.png'),
      expect.objectContaining({ signal: expect.anything(), redirect: 'manual' }),
    );
    expect(source).toMatchObject({ width: 6, height: 7, format: 'png', source: 'url' });
  });

  it('默认拒绝任何主机（本机也不放行）', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    for (const url of [
      'http://localhost/shot.png',
      'http://127.0.0.1/shot.png',
      'http://[::1]/shot.png',
      'https://example.com/shot.png',
    ]) {
      await expect(readScreenshotSource({ url })).rejects.toThrow('默认不允许访问任何主机');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('显式放行后允许访问 localhost 与回环 IP', async () => {
    configureScreenshotAllowlist('localhost,127.0.0.1,::1');
    const png = await solidPng(2, 2);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array(png))),
    );

    for (const url of [
      'http://localhost/shot.png',
      'http://127.0.0.1/shot.png',
      'http://[::1]/shot.png',
    ]) {
      await expect(readScreenshotSource({ url })).resolves.toMatchObject({ source: 'url' });
    }
  });

  it('纯数字或空字符串参数不抛错，按主机名处理', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    configureScreenshotAllowlist(10);
    await expect(readScreenshotSource({ url: 'http://localhost/shot.png' })).rejects.toThrow(
      '不允许访问主机',
    );

    configureScreenshotAllowlist('');
    await expect(readScreenshotSource({ url: 'http://localhost/shot.png' })).rejects.toThrow(
      '默认不允许访问任何主机',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('按 --screenshot-allow 放行域名/IP', async () => {
    configureScreenshotAllowlist('example.com, 10.0.0.8');
    const png = await solidPng(2, 2);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array(png))),
    );

    await expect(
      readScreenshotSource({ url: 'https://example.com/shot.png' }),
    ).resolves.toMatchObject({ source: 'url' });
    await expect(readScreenshotSource({ url: 'https://10.0.0.8/shot.png' })).resolves.toMatchObject(
      {
        source: 'url',
      },
    );
    await expect(readScreenshotSource({ url: 'https://other.com/shot.png' })).rejects.toThrow(
      '不允许访问主机',
    );
  });

  it('白名单传 * 时放行全部主机', async () => {
    configureScreenshotAllowlist('*');
    const png = await solidPng(2, 2);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array(png))),
    );

    await expect(
      readScreenshotSource({ url: 'https://example.com/shot.png' }),
    ).resolves.toMatchObject({ source: 'url' });
  });

  it('重定向到白名单外的主机被拒绝', async () => {
    configureScreenshotAllowlist('127.0.0.1');
    const fetchMock = vi.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://evil.example/shot.png' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(readScreenshotSource({ url: 'http://127.0.0.1/shot.png' })).rejects.toThrow(
      '不允许访问主机',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('重定向到白名单内的地址继续跟随', async () => {
    configureScreenshotAllowlist('127.0.0.1');
    const png = await solidPng(3, 3);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: '/next.png' } }),
      )
      .mockResolvedValueOnce(new Response(new Uint8Array(png)));
    vi.stubGlobal('fetch', fetchMock);

    const source = await readScreenshotSource({ url: 'http://127.0.0.1/shot.png' });

    expect(source).toMatchObject({ width: 3, height: 3, source: 'url' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('拒绝非 http/https 的 url', async () => {
    await expect(readScreenshotSource({ url: 'file:///tmp/shot.png' })).rejects.toThrow(
      '只支持 http/https',
    );
    await expect(readScreenshotSource({ url: 'not-a-url' })).rejects.toThrow('不是合法 URL');
  });

  it('下载失败或内容不是图片时报错', async () => {
    configureScreenshotAllowlist('localhost');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 404 })),
    );
    await expect(readScreenshotSource({ url: 'http://localhost/shot.png' })).rejects.toThrow(
      'HTTP 404',
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html></html>', { status: 200 })),
    );
    await expect(readScreenshotSource({ url: 'http://localhost/shot.png' })).rejects.toThrow();
  });

  it('拒绝同时传 url 和 base64', async () => {
    await expect(
      readScreenshotSource({ url: 'https://example.com/a.png', base64: 'aGVsbG8=' }),
    ).rejects.toThrow('只能传入');
  });
});

describe('normalizeImage', () => {
  it('拒绝无法解码的格式', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    await expect(normalizeImage(svg)).rejects.toThrow('无法解码');
  });
});

describe('resolveCompareSize', () => {
  const base = { maxComparePixels: 10_000_000 };

  it('auto 按较窄一侧定宽，不放大，并提醒宽度不一致', () => {
    const size = resolveCompareSize(
      { width: 200, height: 100 },
      { width: 100, height: 50 },
      { ...base, compareSize: 'auto' },
    );

    expect(size).toMatchObject({ width: 100, height: 50 });
    expect(size.warnings.join('')).toContain('推荐传入与设计图等宽的截图');
  });

  it('宽度一致时不提醒宽度，也不缩放', () => {
    const size = resolveCompareSize(
      { width: 200, height: 100 },
      { width: 200, height: 100 },
      { ...base, compareSize: 'auto' },
    );

    expect(size).toMatchObject({
      width: 200,
      height: 100,
      designHeight: 100,
      screenshotHeight: 100,
    });
    expect(size.warnings).toEqual([]);
  });

  it('design 以设计宽度为准，截图更窄时提示放大', () => {
    const size = resolveCompareSize(
      { width: 200, height: 100 },
      { width: 100, height: 50 },
      { ...base, compareSize: 'design' },
    );

    expect(size).toMatchObject({ width: 200, height: 100 });
    expect(size.warnings.join('')).toContain('放大');
  });

  it('宽高比不一致不报错：按宽度对齐后只对比顶部公共高度', () => {
    const size = resolveCompareSize(
      { width: 200, height: 100 },
      { width: 100, height: 100 },
      { ...base, compareSize: 'auto' },
    );

    expect(size).toMatchObject({
      width: 100,
      height: 50,
      designHeight: 50,
      screenshotHeight: 100,
    });
    expect(size.warnings.join('')).toContain('仅对比顶部 50px');
    expect(size.warnings.join('')).toContain('截图底部 50px 未参与对比');
  });

  it('超过像素上限时等比缩小', () => {
    const size = resolveCompareSize(
      { width: 2000, height: 1000 },
      { width: 2000, height: 1000 },
      { ...base, compareSize: 'design', maxComparePixels: 100_000 },
    );

    expect(size.width * size.height).toBeLessThanOrEqual(100_000);
    expect(size.warnings.join('')).toContain('缩小');
  });
});

describe('裁剪坐标', () => {
  it('design_crop 百分比字符串相对画板', () => {
    const crop = cropSchema.parse({ x: '10%', y: '10%', width: '50%', height: '50%' });
    const rect = cropToDesignRect(crop, { width: 100, height: 200 });

    expect(rect).toEqual({ x: 10, y: 20, width: 50, height: 100 });
  });

  it('clampDesignRect 把越界部分钳制回画板', () => {
    const rect = clampDesignRect(
      { x: -10, y: 0, width: 120, height: 50 },
      { width: 100, height: 100 },
    );

    expect(rect).toEqual({ x: 0, y: 0, width: 100, height: 50 });
  });

  it('screenshot_crop 百分比字符串按截图尺寸换算', () => {
    const crop = cropSchema.parse({ x: '10%', y: '10%', width: '20%', height: '20%' });
    const rect = cropToScreenshotRect(crop, { width: 100, height: 200 });

    expect(rect).toEqual({ left: 10, top: 20, width: 20, height: 40 });
  });

  it('screenshot_crop 越界报错', () => {
    const crop = cropSchema.parse({ x: '90px', y: 0, width: '20px', height: 20 });
    expect(() => cropToScreenshotRect(crop, { width: 100, height: 100 })).toThrow('超出截图范围');
  });

  it('ignore_regions 从截图坐标映射到对比画布', () => {
    const regions = [cropSchema.parse({ x: 10, y: 20, width: 20, height: 40 })];
    const rects = mapIgnoreRegions(
      regions,
      { left: 10, top: 20, width: 100, height: 200 },
      { width: 50, height: 100 },
    );

    expect(rects).toEqual([{ left: 5, top: 10, width: 10, height: 20 }]);
  });

  it('ignore_regions 支持百分比字符串', () => {
    const regions = [cropSchema.parse({ x: '10%', y: '10%', width: '20%', height: '20%' })];
    const rects = mapIgnoreRegions(
      regions,
      { left: 0, top: 0, width: 100, height: 100 },
      { width: 50, height: 50 },
    );

    expect(rects).toEqual([{ left: 5, top: 5, width: 10, height: 10 }]);
  });

  it('ignore_regions 因对比画布更矮而超出底部时按画布钳制', () => {
    const regions = [cropSchema.parse({ x: 0, y: 60, width: 100, height: 20 })];
    const rects = mapIgnoreRegions(
      regions,
      { left: 0, top: 0, width: 100, height: 200 },
      { width: 50, height: 50 },
    );

    expect(rects).toEqual([{ left: 0, top: 30, width: 50, height: 10 }]);
  });
});

describe('cropTopRows', () => {
  it('按行截取顶部像素', () => {
    const raw = { data: Buffer.alloc(10 * 4 * 4), width: 4, height: 10 };
    const cropped = cropTopRows(raw, 3);

    expect(cropped).toMatchObject({ width: 4, height: 3 });
    expect(cropped.data.length).toBe(4 * 3 * 4);
  });

  it('高度不足时保持原图', () => {
    const raw = { data: Buffer.alloc(4 * 2 * 4), width: 4, height: 2 };

    expect(cropTopRows(raw, 2)).toBe(raw);
    expect(() => cropTopRows(raw, 3)).toThrow('超出图片范围');
  });
});

describe('裁剪坐标解析', () => {
  it('数字按 px', () => {
    const crop = cropSchema.parse({ x: 10, y: 20, width: 30, height: 40 });

    expect(crop).toEqual({
      x: { value: 10, unit: 'px' },
      y: { value: 20, unit: 'px' },
      width: { value: 30, unit: 'px' },
      height: { value: 40, unit: 'px' },
    });
  });

  it('px 字符串按 px', () => {
    const crop = cropSchema.parse({ x: '10px', y: '20PX', width: '30.5px', height: '+40px' });

    expect(crop).toEqual({
      x: { value: 10, unit: 'px' },
      y: { value: 20, unit: 'px' },
      width: { value: 30.5, unit: 'px' },
      height: { value: 40, unit: 'px' },
    });
  });

  it('百分比字符串保留 0-100 语义与单位', () => {
    const crop = cropSchema.parse({ x: '12.5%', y: '0%', width: '50%', height: '100%' });

    expect(crop).toEqual({
      x: { value: 12.5, unit: 'percent' },
      y: { value: 0, unit: 'percent' },
      width: { value: 50, unit: 'percent' },
      height: { value: 100, unit: 'percent' },
    });
  });

  it('x/y 允许负 px', () => {
    const crop = cropSchema.parse({ x: '-10px', y: -5, width: 10, height: 10 });

    expect(crop.x).toEqual({ value: -10, unit: 'px' });
    expect(crop.y).toEqual({ value: -5, unit: 'px' });
  });

  it('省略 x/y 时默认为 0px', () => {
    const crop = cropSchema.parse({ width: 10, height: 20 });

    expect(crop.x).toEqual({ value: 0, unit: 'px' });
    expect(crop.y).toEqual({ value: 0, unit: 'px' });
  });

  it.each(['abc', '50em', '', '50', '50 %', ' 50px', '50px ', '--10px', '1e2px'])(
    '拒绝非法坐标字符串 %j',
    (value) => {
      const result = cropSchema.safeParse({ x: value, y: 0, width: 10, height: 10 });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toContain('无法解析');
      }
    },
  );

  it.each(['-10%', '100.1%'])('拒绝超范围百分比 %j', (value) => {
    const result = cropSchema.safeParse({ x: value, y: 0, width: 10, height: 10 });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain('0-100');
    }
  });

  it.each([
    ['width', { width: '-10px', height: 10 }],
    ['width', { width: '0%', height: 10 }],
    ['height', { width: 10, height: 0 }],
  ])('拒绝非正数宽高（%s）', (_label, dimensions) => {
    const result = cropSchema.safeParse({ x: 0, y: 0, ...dimensions });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain('必须为正数');
    }
  });
});

describe('toRawRgba', () => {
  it('先裁剪再缩放到目标尺寸', async () => {
    const png = await solidPng(100, 100);
    const raw = await toRawRgba(png, {
      extract: { left: 10, top: 10, width: 40, height: 20 },
      resize: { width: 20, height: 10 },
    });

    expect(raw.width).toBe(20);
    expect(raw.height).toBe(10);
    expect(raw.data.length).toBe(20 * 10 * 4);
  });

  it('裁剪顺序在缩放之前', async () => {
    const png = await twoColorPng(20, 10);
    const raw = await toRawRgba(png, {
      extract: { left: 10, top: 0, width: 10, height: 10 },
      resize: { width: 4, height: 4 },
    });

    expect([...raw.data.subarray(0, 3)]).toEqual([0, 0, 255]);
  });
});
