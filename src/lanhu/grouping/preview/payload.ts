/**
 * images 列表输入解析：兼容蓝湖 /api/project/images 完整响应、data.images、
 * 裸 images 数组，以及 playground 的 { name, items } / {id,x,y,w,h} 形式。
 */
import type { ImageSummary } from '../../../api';

export interface ParsedImages {
  name: string;
  items: ImageSummary[];
}

export function parseImagesPayload(text: string): ParsedImages {
  if (text.trim().length === 0) throw new Error('请粘贴 images JSON');

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('JSON 解析失败');
  }

  return parseImagesData(parsed);
}

export function parseImagesData(parsed: unknown): ParsedImages {
  const rawItems = findImages(parsed);
  if (!rawItems) throw new Error('没有找到 images 数组');

  const items = rawItems.map((raw, index) => normalizeItem(raw, index));
  assertUniqueIds(items);

  return {
    name: findName(parsed) ?? 'images',
    items,
  };
}

function normalizeItem(value: unknown, index: number): ImageSummary {
  if (!isRecord(value)) throw new Error(`第 ${index + 1} 项不是对象`);

  const rawId = value.id;
  const id =
    typeof rawId === 'string'
      ? rawId.trim()
      : typeof rawId === 'number'
        ? String(rawId)
        : `item-${index + 1}`;
  if (!id) throw new Error(`第 ${index + 1} 项缺少 id`);

  const position_x = numberField(value, id, ['position_x', 'x']);
  const position_y = numberField(value, id, ['position_y', 'y']);
  const width = numberField(value, id, ['width', 'w']);
  const height = numberField(value, id, ['height', 'h']);

  if (width <= 0 || height <= 0) throw new Error(`${id} 的宽高必须大于 0`);

  const name =
    typeof value.name === 'string' && value.name.trim() ? decodeName(value.name.trim()) : id;
  const url =
    optionalString(value.url) ??
    optionalString(value.preview_url) ??
    optionalString(value.cover_url);

  const type = optionalString(value.type);
  const sub_type = optionalString(value.sub_type);
  return {
    id,
    name,
    position_x,
    position_y,
    width,
    height,
    url: url ?? '',
    type: type ?? '',
    sub_type: sub_type ?? '',
    latest_version: optionalString(value.latest_version) ?? '',
    layout_data: typeof value.layout_data === 'string' ? value.layout_data : '',
  };
}

function findImages(parsed: unknown): unknown[] | undefined {
  if (Array.isArray(parsed)) return parsed;
  if (!isRecord(parsed)) return undefined;

  for (const key of ['images', 'items'] as const) {
    const value = parsed[key];
    if (Array.isArray(value)) return value;
  }

  for (const key of ['data', 'result'] as const) {
    const nested = parsed[key];
    if (!isRecord(nested)) continue;
    for (const inner of ['images', 'items'] as const) {
      const value = nested[inner];
      if (Array.isArray(value)) return value;
    }
  }

  return undefined;
}

function findName(parsed: unknown): string | undefined {
  if (!isRecord(parsed)) return undefined;
  const own = optionalString(parsed.name);
  if (own) return own;

  for (const key of ['data', 'result'] as const) {
    const nested = parsed[key];
    if (isRecord(nested)) {
      const name = optionalString(nested.name);
      if (name) return name;
    }
  }
  return undefined;
}

function numberField(raw: Record<string, unknown>, id: string, keys: readonly string[]): number {
  for (const key of keys) {
    const value = raw[key];
    if (value === undefined || value === null || value === '') continue;
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error(`${id}.${key} 必须是数字`);
    return number;
  }
  throw new Error(`${id} 缺少 ${keys.join(' / ')}`);
}

/** 文字卡片背景色保存在 layout_data JSON 里。 */
export function imageBackgroundColor(item: ImageSummary): string | undefined {
  const layoutData = item.layout_data;
  if (typeof layoutData === 'string') {
    try {
      const parsed: unknown = JSON.parse(layoutData);
      if (isRecord(parsed)) return optionalString(parsed.bgcolor);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function assertUniqueIds(items: readonly ImageSummary[]): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) throw new Error(`id 重复：${item.id}`);
    seen.add(item.id);
  }
}

function optionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text.length > 0 ? text : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 蓝湖画板名里可能带 HTML 实体，展示前还原。 */
function decodeName(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => char(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => char(Number.parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function char(value: number): string {
  return String.fromCodePoint(value);
}
