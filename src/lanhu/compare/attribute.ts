import type { SketchLayerNode } from '../design/tree';
import type { DesignRect } from './raster';

export interface LayerRect {
  lid: string;
  name?: string;
  type?: string;
  level: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayerHit extends LayerRect {
  /** 差异区域被该图层覆盖的比例 */
  coverage: number;
}

/** 拍平图层树，生成相对画板左上角的设计坐标矩形 */
export function collectLayerRects(root: SketchLayerNode): LayerRect[] {
  const rootLeft = root.left ?? 0;
  const rootTop = root.top ?? 0;
  const out: LayerRect[] = [];

  const walk = (node: SketchLayerNode): void => {
    const width = node.width ?? 0;
    const height = node.height ?? 0;
    if (node !== root && node.id && width > 0 && height > 0) {
      out.push({
        lid: node.id,
        name: node.name,
        type: node.type,
        level: node.level,
        x: (node.left ?? 0) - rootLeft,
        y: (node.top ?? 0) - rootTop,
        width,
        height,
      });
    }
    for (const child of node.children) walk(child);
  };

  walk(root);
  return out;
}

function intersectArea(a: DesignRect, b: LayerRect): number {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return Math.max(0, right - left) * Math.max(0, bottom - top);
}

/**
 * 把差异区域归属到候选图层。
 *
 * 优先覆盖率高、层级深、面积小的节点；slice 类型降权，避免总是命中切图层。
 * 只基于几何，不感知 z-order / 遮挡，结果应表述为“候选”。
 */
export function attributeRegion(region: DesignRect, layers: LayerRect[], limit = 2): LayerHit[] {
  const regionArea = region.width * region.height;
  if (regionArea <= 0) return [];

  const candidates = layers.flatMap((layer) => {
    const intersection = intersectArea(region, layer);
    if (intersection <= 0) return [];
    const coverage = intersection / regionArea;
    const effective = layer.type === 'slice' ? coverage - 0.5 : coverage;
    if (effective < 0.2) return [];
    return [{ layer, coverage, effective }];
  });

  candidates.sort((a, b) => {
    if (b.effective !== a.effective) return b.effective - a.effective;
    if (b.layer.level !== a.layer.level) return b.layer.level - a.layer.level;
    return a.layer.width * a.layer.height - b.layer.width * b.layer.height;
  });

  const hits = new Map<string, LayerHit>();
  for (const candidate of candidates) {
    if (hits.has(candidate.layer.lid)) continue;
    hits.set(candidate.layer.lid, { ...candidate.layer, coverage: candidate.coverage });
    if (hits.size >= limit) break;
  }
  return [...hits.values()];
}
