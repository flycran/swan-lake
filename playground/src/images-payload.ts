import type { Rect } from './layout';

export interface ParsedImagesPayload {
  name: string;
  items: Rect[];
}

/** 同时接受 playground 的 {id,x,y,w,h} 和 /api/project/images 的原始 image 字段。 */
export function normalizeRect(value: unknown): Rect {
  if (typeof value !== 'object' || value === null) throw new Error('矩形必须是对象');
  const raw = value as Record<string, unknown>;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id) throw new Error('矩形缺少 id');

  const x = numberField(raw, id, 'x', 'position_x');
  const y = numberField(raw, id, 'y', 'position_y');
  const w = numberField(raw, id, 'w', 'width');
  const h = numberField(raw, id, 'h', 'height');
  if (w <= 0 || h <= 0) throw new Error(`${id} 的宽高必须大于 0`);

  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : undefined;
  return { id, x, y, w, h, ...(name ? { name } : {}) };
}

/**
 * 支持四种输入：
 * 1. /api/project/images 完整响应：{ data: { name, images } }
 * 2. { data: { images } } / { images }
 * 3. images 数组
 * 4. playground 的 { name, items }
 */
export function parseImagesPayload(text: string): ParsedImagesPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('JSON 解析失败');
  }

  if (isRecord(parsed) && Array.isArray(parsed.items)) {
    return {
      name: nonEmpty(parsed.name) ?? '自定义案例',
      items: parsed.items.map(normalizeRect),
    };
  }

  const images = findImages(parsed);
  if (!images) throw new Error('没有找到 images 数组');
  return {
    name: findProjectName(parsed) ?? 'images 响应',
    items: images.map(normalizeRect),
  };
}

function findImages(parsed: unknown): unknown[] | undefined {
  if (Array.isArray(parsed)) return parsed;
  if (!isRecord(parsed)) return undefined;
  if (Array.isArray(parsed.images)) return parsed.images;

  for (const key of ['data', 'result'] as const) {
    const nested = parsed[key];
    if (isRecord(nested) && Array.isArray(nested.images)) return nested.images;
  }
  return undefined;
}

function findProjectName(parsed: unknown): string | undefined {
  if (!isRecord(parsed)) return undefined;
  const own = nonEmpty(parsed.name);
  if (own) return own;

  for (const key of ['data', 'result'] as const) {
    const nested = parsed[key];
    if (isRecord(nested)) {
      const name = nonEmpty(nested.name);
      if (name) return name;
    }
  }
  return undefined;
}

function numberField(
  raw: Record<string, unknown>,
  id: string,
  field: string,
  alias: string,
): number {
  const value = raw[field] ?? raw[alias];
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`${id}.${field} 必须是数字`);
  return number;
}

function nonEmpty(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text.length > 0 ? text : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
