import { describe, expect, it } from 'vitest';
import { type PixelCompareOptions, runPixelCompare } from './pixel';
import type { RawImage } from './raster';

type Pixel = [number, number, number, number];

const WHITE: Pixel = [255, 255, 255, 255];
const BLACK: Pixel = [0, 0, 0, 255];

function rawImage(width: number, height: number, paint: (x: number, y: number) => Pixel): RawImage {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = paint(x, y);
      const index = (y * width + x) * 4;
      data[index] = r;
      data[index + 1] = g;
      data[index + 2] = b;
      data[index + 3] = a;
    }
  }
  return { data, width, height };
}

function options(overrides: Partial<PixelCompareOptions> = {}): PixelCompareOptions {
  return {
    threshold: 0.1,
    includeAA: true,
    gridSize: 4,
    maxRegions: 8,
    ignoreRects: [],
    ...overrides,
  };
}

describe('runPixelCompare', () => {
  it('完全相同的图没有差异', () => {
    const design = rawImage(16, 16, () => WHITE);
    const result = runPixelCompare(design, design, options());

    expect(result.diffPixels).toBe(0);
    expect(result.diffRatio).toBe(0);
    expect(result.bbox).toBeNull();
    expect(result.regions).toEqual([]);
    expect(result.regionCount).toBe(0);
  });

  it('定位单色块并生成区域', () => {
    const design = rawImage(32, 32, () => WHITE);
    const screenshot = rawImage(32, 32, (x, y) =>
      x >= 8 && x < 16 && y >= 8 && y < 16 ? BLACK : WHITE,
    );

    const result = runPixelCompare(design, screenshot, options({ gridSize: 8 }));

    expect(result.diffPixels).toBe(64);
    expect(result.bbox).toEqual({ left: 8, top: 8, right: 16, bottom: 16 });
    expect(result.regions).toHaveLength(1);
    expect(result.regions[0]).toMatchObject({
      x: 8,
      y: 8,
      width: 8,
      height: 8,
      diffPixels: 64,
    });
    expect(result.heatGrid.cells[1]?.[1]).toBeGreaterThan(0);
  });

  it('忽略区域同时扣除差异和分母', () => {
    const design = rawImage(32, 32, () => WHITE);
    const screenshot = rawImage(32, 32, (x, y) =>
      x >= 8 && x < 16 && y >= 8 && y < 16 ? BLACK : WHITE,
    );

    const result = runPixelCompare(
      design,
      screenshot,
      options({ ignoreRects: [{ left: 4, top: 4, width: 16, height: 16 }] }),
    );

    expect(result.diffPixels).toBe(0);
    expect(result.validPixels).toBe(32 * 32 - 16 * 16);
  });

  it('分离的色块聚合为多个区域', () => {
    const design = rawImage(64, 64, () => WHITE);
    const screenshot = rawImage(64, 64, (x, y) => {
      const inFirst = x >= 4 && x < 8 && y >= 4 && y < 8;
      const inSecond = x >= 40 && x < 44 && y >= 40 && y < 44;
      return inFirst || inSecond ? BLACK : WHITE;
    });

    const result = runPixelCompare(design, screenshot, options({ gridSize: 4 }));

    expect(result.regionCount).toBe(2);
    expect(result.regions).toHaveLength(2);
  });

  it('maxRegions 限制返回数量但保留总数', () => {
    const design = rawImage(64, 64, () => WHITE);
    const rects: Array<[number, number]> = [
      [4, 4],
      [20, 4],
      [36, 4],
      [52, 4],
      [4, 20],
    ];
    const screenshot = rawImage(64, 64, (x, y) =>
      rects.some(([rx, ry]) => x >= rx && x < rx + 4 && y >= ry && y < ry + 4) ? BLACK : WHITE,
    );

    const result = runPixelCompare(design, screenshot, options({ gridSize: 4, maxRegions: 2 }));

    expect(result.regionCount).toBe(5);
    expect(result.regions).toHaveLength(2);
  });

  it('尺寸不一致时报错', () => {
    const design = rawImage(16, 16, () => WHITE);
    const screenshot = rawImage(8, 8, () => WHITE);

    expect(() => runPixelCompare(design, screenshot, options())).toThrow('尺寸不一致');
  });
});
