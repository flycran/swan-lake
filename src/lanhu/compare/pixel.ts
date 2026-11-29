import pixelmatch from 'pixelmatch';
import type { PixelRect } from '../asset/crop';
import type { RawImage } from './raster';

export interface RegionReport {
  x: number;
  y: number;
  width: number;
  height: number;
  diffPixels: number;
  validPixels: number;
  /** 区域内差异像素 / 区域内有效像素 */
  regionRatio: number;
  /** 区域内差异像素 / 全图有效像素 */
  globalRatio: number;
}

export interface HeatGrid {
  size: number;
  /** [row][col] 差异比例 0-1 */
  cells: number[][];
}

export interface PixelCompareResult {
  diffPixels: number;
  validPixels: number;
  diffRatio: number;
  bbox: { left: number; top: number; right: number; bottom: number } | null;
  regions: RegionReport[];
  regionCount: number;
  heatGrid: HeatGrid;
  /** RGBA diff mask：差异像素 alpha > 0，用于生成可视化差异图 */
  mask: Buffer;
}

export interface PixelCompareOptions {
  threshold: number;
  includeAA: boolean;
  gridSize: number;
  maxRegions: number;
  ignoreRects?: PixelRect[];
}

const HEAT_SIZE = 3;

function intersectionRect(rect: PixelRect, width: number, height: number): PixelRect | null {
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(width, rect.left + rect.width);
  const bottom = Math.min(height, rect.top + rect.height);
  if (right <= left || bottom <= top) return null;
  return { left, top, width: right - left, height: bottom - top };
}

/**
 * 逐像素对比并聚合差异区域。
 *
 * 内部使用 pixelmatch 的 diffMask：透明处为相同，带 alpha 的像素为差异。
 * 忽略区域会把差异像素和有效像素同时扣除。
 */
export function runPixelCompare(
  design: RawImage,
  screenshot: RawImage,
  options: PixelCompareOptions,
): PixelCompareResult {
  if (design.width !== screenshot.width || design.height !== screenshot.height) {
    throw new Error(
      `对比图尺寸不一致：设计 ${design.width}x${design.height}，截图 ${screenshot.width}x${screenshot.height}`,
    );
  }

  const { width, height } = design;
  const totalPixels = width * height;
  const mask = Buffer.alloc(totalPixels * 4);
  pixelmatch(design.data, screenshot.data, mask, width, height, {
    threshold: options.threshold,
    includeAA: options.includeAA,
    diffMask: true,
    diffColor: [255, 0, 255],
    diffColorAlt: [0, 128, 255],
  });

  const valid = new Uint8Array(totalPixels).fill(1);
  let ignoredPixels = 0;
  for (const rawRect of options.ignoreRects ?? []) {
    const rect = intersectionRect(rawRect, width, height);
    if (!rect) continue;
    for (let y = rect.top; y < rect.top + rect.height; y += 1) {
      const row = y * width;
      for (let x = rect.left; x < rect.left + rect.width; x += 1) {
        const index = row + x;
        if (valid[index]) {
          valid[index] = 0;
          ignoredPixels += 1;
        }
        mask[index * 4 + 3] = 0;
      }
    }
  }

  const cols = Math.ceil(width / options.gridSize);
  const rows = Math.ceil(height / options.gridSize);
  const hot = new Uint8Array(cols * rows);
  const heatDiff = new Uint32Array(HEAT_SIZE * HEAT_SIZE);
  const heatValid = new Uint32Array(HEAT_SIZE * HEAT_SIZE);

  let diffPixels = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    const heatRow = Math.min(HEAT_SIZE - 1, Math.floor((y / height) * HEAT_SIZE));
    for (let x = 0; x < width; x += 1) {
      const index = row + x;
      if (!valid[index]) continue;

      const heatCol = Math.min(HEAT_SIZE - 1, Math.floor((x / width) * HEAT_SIZE));
      const heatIndex = heatRow * HEAT_SIZE + heatCol;
      heatValid[heatIndex] = (heatValid[heatIndex] ?? 0) + 1;

      if (mask[index * 4 + 3] === 0) continue;

      diffPixels += 1;
      heatDiff[heatIndex] = (heatDiff[heatIndex] ?? 0) + 1;
      hot[Math.floor(y / options.gridSize) * cols + Math.floor(x / options.gridSize)] = 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  const validPixels = totalPixels - ignoredPixels;
  const diffRatio = validPixels > 0 ? diffPixels / validPixels : 0;

  const regions = collectRegions({
    mask,
    valid,
    hot,
    cols,
    gridSize: options.gridSize,
    width,
    height,
    validPixels,
  }).sort((a, b) => b.diffPixels - a.diffPixels);

  const heatCells: number[][] = [];
  for (let row = 0; row < HEAT_SIZE; row += 1) {
    const cells: number[] = [];
    for (let col = 0; col < HEAT_SIZE; col += 1) {
      const index = row * HEAT_SIZE + col;
      const denominator = heatValid[index] ?? 0;
      cells.push(denominator > 0 ? (heatDiff[index] ?? 0) / denominator : 0);
    }
    heatCells.push(cells);
  }

  return {
    diffPixels,
    validPixels,
    diffRatio,
    bbox: diffPixels > 0 ? { left: minX, top: minY, right: maxX + 1, bottom: maxY + 1 } : null,
    regions: regions.slice(0, options.maxRegions),
    regionCount: regions.length,
    heatGrid: { size: HEAT_SIZE, cells: heatCells },
    mask,
  };
}

interface RegionInput {
  mask: Buffer;
  valid: Uint8Array;
  hot: Uint8Array;
  cols: number;
  gridSize: number;
  width: number;
  height: number;
  validPixels: number;
}

/** hot cell 做 8 邻接连通域，再用实际差异像素细化包围盒 */
function collectRegions(input: RegionInput): RegionReport[] {
  const { mask, valid, hot, cols, gridSize, width, height, validPixels } = input;
  const rows = Math.ceil(height / gridSize);
  const visited = new Uint8Array(hot.length);
  const regions: RegionReport[] = [];

  for (let start = 0; start < hot.length; start += 1) {
    if (!hot[start] || visited[start]) continue;

    const queue = [start];
    visited[start] = 1;
    const cells: number[] = [];
    while (queue.length > 0) {
      const cell = queue.pop() as number;
      cells.push(cell);
      const cellX = cell % cols;
      const cellY = Math.floor(cell / cols);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = cellX + dx;
          const ny = cellY + dy;
          if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
          const neighbor = ny * cols + nx;
          if (!hot[neighbor] || visited[neighbor]) continue;
          visited[neighbor] = 1;
          queue.push(neighbor);
        }
      }
    }

    let regionDiff = 0;
    let regionValid = 0;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    for (const cell of cells) {
      const cellX = cell % cols;
      const cellY = Math.floor(cell / cols);
      const left = cellX * gridSize;
      const top = cellY * gridSize;
      const right = Math.min(width, left + gridSize);
      const bottom = Math.min(height, top + gridSize);
      for (let y = top; y < bottom; y += 1) {
        const row = y * width;
        for (let x = left; x < right; x += 1) {
          const index = row + x;
          if (!valid[index]) continue;
          regionValid += 1;
          if (mask[index * 4 + 3] === 0) continue;
          regionDiff += 1;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (regionDiff === 0 || maxX < 0) continue;
    regions.push({
      x: minX,
      y: minY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
      diffPixels: regionDiff,
      validPixels: regionValid,
      regionRatio: regionValid > 0 ? regionDiff / regionValid : 0,
      globalRatio: validPixels > 0 ? regionDiff / validPixels : 0,
    });
  }

  return regions;
}
