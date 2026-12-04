import type { ImageSummary } from '../../api';

interface Box extends Bounds {
  id: string;
  name: string;
}

interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Row {
  y: number;
  boxes: Box[];
}

interface Group {
  label: string;
  bounds: Bounds;
  boxes: Box[];
  rows: Row[];
}

interface Section {
  regionNo: number;
  label: string;
  bounds: Bounds;
  boxes: Box[];
  groups: Group[];
}

interface Edge {
  a: number;
  b: number;
  weight: number;
}

export interface BoardMapOptions {
  gap?: number;
  tightGap?: number;
  search?: string;
}

export interface BoardMapResult {
  report: string;
  boardCount: number;
  sectionCount: number;
  groupCount: number;
  unpositionedCount: number;
  gap: number;
  tightGap: number;
}

const DEFAULT_GAP = 100;
const MIN_GAP = 24;
const MAX_GAP = 240;

export function buildBoardMap(
  images: ImageSummary[],
  projectName: string | undefined,
  options: BoardMapOptions = {},
): BoardMapResult {
  const { boxes, unpositioned } = toBoxes(images);
  const search = options.search?.trim();
  const missing = search
    ? unpositioned.filter(
        (image) => decodeName(image.name).includes(search) || image.id.includes(search),
      )
    : unpositioned;

  const gap = options.gap ?? estimateGap(boxes);
  const tightGap = Math.min(gap, options.tightGap ?? Math.max(8, Math.round(gap * 0.55)));
  const sections = clusterSections(boxes, gap, tightGap);
  const shown = search ? sections.filter((section) => sectionMatches(section, search)) : sections;

  return {
    report: formatReport(projectName, boxes, missing, shown, {
      totalSections: sections.length,
      totalGroups: sections.reduce((sum, section) => sum + section.groups.length, 0),
      search,
      boardCount: boxes.length + missing.length,
    }),
    boardCount: boxes.length + missing.length,
    sectionCount: sections.length,
    groupCount: sections.reduce((sum, section) => sum + section.groups.length, 0),
    unpositionedCount: missing.length,
    gap,
    tightGap,
  };
}

function toBoxes(images: ImageSummary[]): { boxes: Box[]; unpositioned: ImageSummary[] } {
  const boxes: Box[] = [];
  const unpositioned: ImageSummary[] = [];

  for (const image of images) {
    const { position_x: x, position_y: y, width: w, height: h } = image;
    if (!valid(x) || !valid(y) || !valid(w) || !valid(h) || w <= 0 || h <= 0) {
      unpositioned.push(image);
      continue;
    }
    boxes.push({ id: image.id, name: decodeName(image.name), x, y, w, h });
  }

  return { boxes, unpositioned };
}

function valid(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

// 名称可能带 HTML 实体（如 &#x2F;），解码后再匹配和展示。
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
  return value >= 0 && value <= 0x10ffff ? String.fromCodePoint(value) : '';
}

function estimateGap(boxes: Box[]): number {
  if (boxes.length === 0) return DEFAULT_GAP;
  const sides = boxes.map((box) => Math.min(box.w, box.h)).sort((a, b) => a - b);
  const median = sides[Math.floor(sides.length / 2)] ?? DEFAULT_GAP;
  return Math.max(MIN_GAP, Math.min(MAX_GAP, Math.round(median * 0.45)));
}

function clusterSections(boxes: Box[], gap: number, tightGap: number): Section[] {
  if (boxes.length === 0) return [];

  const edges = buildMst(boxes);
  const sections = unionClusters(boxes.length, edges, gap);
  const groups = unionClusters(boxes.length, edges, tightGap);
  const groupOf = new Map<number, number>();
  groups.forEach((indices, index) => {
    for (const board of indices) groupOf.set(board, index);
  });

  const tolerance = Math.max(8, Math.min(24, Math.round(gap * 0.15)));
  const sorted = sections
    .map((indices) => {
      const groupIndexes = new Set<number>();
      for (const board of indices) {
        const group = groupOf.get(board);
        if (group !== undefined) groupIndexes.add(group);
      }
      const members = indices.map((index) => boxes[index]!);
      const children = [...groupIndexes]
        .map((index) =>
          makeGroup(
            groups[index]!.map((board) => boxes[board]!),
            gap,
          ),
        )
        .sort((a, b) => compare(a.bounds, b.bounds, tolerance));
      return makeSection(members, children);
    })
    .sort((a, b) => compare(a.bounds, b.bounds, tolerance));

  sorted.forEach((section, index) => {
    section.regionNo = index + 1;
  });
  return sorted;
}

/* 单链接聚类：MST 边权为矩形之间的最短空白距离。 */
function buildMst(boxes: Box[]): Edge[] {
  const count = boxes.length;
  const used = new Array(count).fill(false);
  const best = new Array(count).fill(Number.POSITIVE_INFINITY);
  const from = new Array(count).fill(-1);
  const edges: Edge[] = [];
  best[0] = 0;

  for (let step = 0; step < count; step += 1) {
    let index = -1;
    let weight = Number.POSITIVE_INFINITY;
    for (let i = 0; i < count; i += 1) {
      if (!used[i] && best[i]! < weight) {
        index = i;
        weight = best[i]!;
      }
    }
    if (index < 0) break;

    used[index] = true;
    if (from[index]! >= 0) edges.push({ a: from[index]!, b: index, weight: best[index]! });

    for (let i = 0; i < count; i += 1) {
      if (used[i]) continue;
      const next = gapBetween(boxes[index]!, boxes[i]!);
      if (next < best[i]!) {
        best[i] = next;
        from[i] = index;
      }
    }
  }

  return edges;
}

function unionClusters(count: number, edges: Edge[], threshold: number): number[][] {
  const parent = Array.from({ length: count }, (_, index) => index);
  const find = (value: number): number => {
    let root = value;
    while (parent[root] !== root) root = parent[root]!;
    return root;
  };

  for (const edge of edges) {
    if (edge.weight > threshold) continue;
    const a = find(edge.a);
    const b = find(edge.b);
    if (a !== b) parent[b] = a;
  }

  const groups = new Map<number, number[]>();
  for (let i = 0; i < count; i += 1) {
    const root = find(i);
    const group = groups.get(root);
    if (group) group.push(i);
    else groups.set(root, [i]);
  }
  return [...groups.values()];
}

function gapBetween(a: Box, b: Box): number {
  const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));
  const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
  return Math.hypot(dx, dy);
}

function makeGroup(boxes: Box[], gap: number): Group {
  return {
    label: labelOf(boxes),
    bounds: boundsOf(boxes),
    boxes,
    rows: rowsOf(boxes, rowTolerance(gap)),
  };
}

function makeSection(boxes: Box[], groups: Group[]): Section {
  return {
    regionNo: 0,
    label: groups.length === 1 ? groups[0]!.label : labelOf(boxes),
    bounds: boundsOf(boxes),
    boxes,
    groups,
  };
}

function rowTolerance(gap: number): number {
  return Math.max(4, Math.min(12, Math.round(gap * 0.1)));
}

// 行内按 x 排序；行间按 y 排序。
function rowsOf(boxes: Box[], tolerance: number): Row[] {
  const sorted = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
  const rows: Array<{ y: number; maxY: number; boxes: Box[] }> = [];

  for (const box of sorted) {
    const last = rows[rows.length - 1];
    if (last && box.y <= last.maxY + tolerance) {
      last.boxes.push(box);
      last.maxY = Math.max(last.maxY, box.y + box.h);
    } else {
      rows.push({ y: box.y, maxY: box.y + box.h, boxes: [box] });
    }
  }

  return rows.map((row) => ({
    y: row.y,
    boxes: row.boxes.sort((a, b) => a.x - b.x || a.id.localeCompare(b.id)),
  }));
}

function boundsOf(boxes: Box[]): Bounds {
  const first = boxes[0];
  if (!first) return { x: 0, y: 0, w: 0, h: 0 };

  let x = first.x;
  let y = first.y;
  let right = first.x + first.w;
  let bottom = first.y + first.h;
  for (const box of boxes.slice(1)) {
    x = Math.min(x, box.x);
    y = Math.min(y, box.y);
    right = Math.max(right, box.x + box.w);
    bottom = Math.max(bottom, box.y + box.h);
  }
  return { x, y, w: right - x, h: bottom - y };
}

function compare(a: Bounds, b: Bounds, tolerance: number): number {
  if (Math.abs(a.y - b.y) > tolerance) return a.y - b.y;
  if (Math.abs(a.x - b.x) > tolerance) return a.x - b.x;
  return a.y - b.y || a.x - b.x;
}

function labelOf(boxes: Box[]): string {
  const ordered = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
  const names = ordered.map((box) => box.name.trim()).filter(Boolean);
  if (names.length === 0) return '未命名';
  if (names.length === 1) return truncate(cleanName(names[0]!), 30);

  const cleaned = names.map(cleanName);
  let prefix = cleaned[0]!;
  for (const name of cleaned.slice(1)) {
    while (prefix && !name.startsWith(prefix)) prefix = prefix.slice(0, -1);
  }
  prefix = prefix.replace(/[\s\-_/·:：]+$/g, '').trim();
  if (prefix.length >= 2 && !/^[\d\s\-_.]+$/.test(prefix)) return truncate(prefix, 30);

  const heads = cleaned
    .map((name) => name.match(/^(.{2,}?)[\s\-_/·:：]/)?.[1]?.trim())
    .filter((head): head is string => Boolean(head) && !/^[\d\s\-_.]+$/.test(head!));
  const counts = new Map<string, number>();
  for (const head of heads) counts.set(head, (counts.get(head) ?? 0) + 1);
  const majority = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (majority && majority[1] >= Math.ceil(cleaned.length * 0.7)) return truncate(majority[0], 30);

  return truncate(`${cleaned[0]} 等`, 30);
}

function cleanName(name: string): string {
  return name.replace(/\s*(?:副本|备份)(?:\s*\d+)?\s*$/g, '').trim() || name.trim();
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function sectionMatches(section: Section, search: string): boolean {
  return (
    section.label.includes(search) ||
    section.groups.some((group) => group.label.includes(search)) ||
    section.boxes.some((box) => matchesBox(box, search))
  );
}

function matchesBox(box: Box, search: string): boolean {
  return box.name.includes(search) || box.id.includes(search);
}

interface ReportMeta {
  totalSections: number;
  totalGroups: number;
  search: string | undefined;
  boardCount: number;
}

function formatReport(
  projectName: string | undefined,
  all: Box[],
  missing: ImageSummary[],
  sections: Section[],
  meta: ReportMeta,
): string {
  const lines = [`# 项目总看板${projectName ? ` · 「${projectName}」` : ''}`, ''];
  lines.push(
    `${meta.boardCount} 个画板｜${meta.totalSections} 个区域｜${meta.totalGroups} 个邻近组${
      missing.length > 0 ? `｜未定位 ${missing.length}` : ''
    }`,
  );
  if (all.length > 0) {
    const bounds = boundsOf(all);
    lines.push(`画布：x ${range(bounds.x, bounds.w)} · y ${range(bounds.y, bounds.h)}`);
  }
  lines.push('', '> 按画板间距聚类；行内并列，行间通常为流程下一步。', '');

  if (sections.length === 0) {
    lines.push(meta.search ? '（没有匹配的区域）' : '（没有画板）');
  } else {
    for (const section of sections) {
      lines.push(formatSection(section), '');
    }
  }

  if (missing.length > 0) {
    lines.push(`## 未定位画板 · ${missing.length}`);
    for (const image of missing) lines.push(`- 「${decodeName(image.name)}」 (${image.id})`);
  }

  return lines.join('\n').trimEnd();
}

function formatSection(section: Section): string {
  const size = uniformSize(section.boxes);
  const lines = [
    `## R${section.regionNo} · 「${section.label}」 · ${section.boxes.length} 块${
      size ? ` · ${size}` : ''
    } · ${formatBounds(section.bounds)}`,
  ];

  if (section.groups.length <= 1) {
    for (const [rowIndex, row] of (section.groups[0]?.rows ?? []).entries()) {
      lines.push(formatRow(row, rowIndex + 1));
    }
    return lines.join('\n');
  }

  for (const [groupIndex, group] of section.groups.entries()) {
    const groupSize = uniformSize(group.boxes);
    lines.push(
      `### R${section.regionNo}-G${groupIndex + 1} · 「${group.label}」 · ${group.boxes.length} 块${
        groupSize ? ` · ${groupSize}` : ''
      } · ${formatBounds(group.bounds)}`,
    );
    for (const [rowIndex, row] of group.rows.entries()) {
      lines.push(formatRow(row, rowIndex + 1));
    }
  }
  return lines.join('\n');
}

function formatRow(row: Row, index: number): string {
  return `- 行 ${index}（y=${fmt(row.y)}）：${row.boxes
    .map((box) => `「${box.name}」 (${box.id})`)
    .join(' → ')}`;
}

function uniformSize(boxes: Box[]): string | undefined {
  const first = boxes[0];
  if (!first) return undefined;
  return boxes.every((box) => box.w === first.w && box.h === first.h)
    ? `${fmt(first.w)}×${fmt(first.h)}`
    : undefined;
}

function formatBounds(bounds: Bounds): string {
  return `x ${range(bounds.x, bounds.w)} · y ${range(bounds.y, bounds.h)}`;
}

function range(start: number, length: number): string {
  return `${fmt(start)}..${fmt(start + length)}`;
}

function fmt(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}
