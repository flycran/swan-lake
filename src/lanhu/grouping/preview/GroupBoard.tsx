import Konva from 'konva';
import {
  forwardRef,
  type MutableRefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import type { ImageSummary } from '../../../api';
import { attachAlignmentGuides } from './alignment-guides';
import { type Bounds, GROUP_PADDING, groupPalette, type Point } from './model';
import { imageBackgroundColor } from './payload';

export interface GroupBoardHandle {
  /** 适应全部画板 */
  fitAll: () => void;
  /** 聚焦第一个组；组很多时作为初始视图 */
  fitInitial: () => void;
  /** 聚焦指定组 */
  fitGroup: (index: number) => void;
  /** 以画布中心缩放视图 */
  zoomBy: (factor: number) => void;
}

interface GroupBoardProps {
  items: ImageSummary[];
  groups: ImageSummary[][];
  selectedGroup: number | null;
  /** 锁定节点编辑；画布缩放/平移始终可用 */
  locked: boolean;
  /** 每次递增触发一次 fitInitial；用于加载新数据后回到合适视图 */
  fitSignal: number;
  /** 拖动/缩放结束后提交节点几何，触发上层重新运行分组算法 */
  onItemsChange: (items: ImageSummary[]) => void;
  /** 双击空白处时返回鼠标的世界坐标 */
  onCreateItem: (position: Point) => void;
  /** 画布内部的节点选中态变化同步给工具栏/快捷键 */
  onSelectedItemIdChange: (itemId: string | null) => void;
  onSelectGroup: (index: number | null) => void;
  onZoomChange: (scale: number) => void;
}

interface ScaleJob {
  (scale: number): void;
}

interface GroupEntry {
  index: number;
  group: ImageSummary[];
  bounds: Bounds;
  area: number;
}

interface ItemNode {
  group: Konva.Group;
  hit: Konva.Rect;
  label: Konva.Group;
  item: ImageSummary;
}

type BuiltItemNode = Omit<ItemNode, 'label'>;

interface PropsRef {
  current: GroupBoardProps;
}

type ImageResult = HTMLImageElement | 'error';

const MIN_SCALE = 0.0005;
const MAX_SCALE = 12;
const FIT_PADDING = 64;
const MIN_NODE_SIZE = 10;
const FONT_FAMILY =
  'system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

const TRANSFORM_ANCHORS = [
  'top-left',
  'top-center',
  'top-right',
  'middle-right',
  'bottom-right',
  'bottom-center',
  'bottom-left',
  'middle-left',
];

// 图片按 URL 缓存；切换分组 / 选中组时不重新下载底图。
const imageCache = new Map<string, ImageResult>();
const imageWaiters = new Map<string, Set<(result: ImageResult) => void>>();

function requestImage(url: string, listener: (result: ImageResult) => void): void {
  const cached = imageCache.get(url);
  if (cached) {
    listener(cached);
    return;
  }

  let waiters = imageWaiters.get(url);
  if (!waiters) {
    waiters = new Set();
    imageWaiters.set(url, waiters);

    const image = new Image();
    image.decoding = 'async';
    image.onload = () => finishImage(url, image);
    image.onerror = () => finishImage(url, 'error');
    image.src = proxyImageUrl(url);
  }

  waiters.add(listener);
}

function finishImage(url: string, result: ImageResult): void {
  imageCache.set(url, result);
  const waiters = imageWaiters.get(url);
  imageWaiters.delete(url);
  if (!waiters) return;
  for (const waiter of waiters) waiter(result);
}

/** 蓝湖封面图有防盗链，统一走本地 /api/image 代理补 Referer。 */
function proxyImageUrl(url: string): string {
  if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('/')) return url;
  if (/^https?:\/\//i.test(url)) return `/api/image?url=${encodeURIComponent(url)}`;
  return url;
}

let measureContext: CanvasRenderingContext2D | null = null;

function measureText(text: string, fontSize: number): number {
  if (!measureContext) {
    const canvas = document.createElement('canvas');
    measureContext = canvas.getContext('2d');
  }
  if (!measureContext) return text.length * fontSize * 0.62;
  measureContext.font = `500 ${fontSize}px ${FONT_FAMILY}`;
  return measureContext.measureText(text).width;
}

function ellipsize(text: string, maxWidth: number, fontSize: number): string {
  if (maxWidth <= 0) return '';
  if (measureText(text, fontSize) <= maxWidth) return text;

  let low = 0;
  let high = text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const candidate = `${text.slice(0, middle)}…`;
    if (measureText(candidate, fontSize) <= maxWidth) low = middle;
    else high = middle - 1;
  }
  return low > 0 ? `${text.slice(0, low)}…` : '…';
}

interface PathContext {
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  closePath(): void;
}

function roundedRectPath(ctx: PathContext, width: number, height: number, radius: number): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(width - r, 0);
  ctx.quadraticCurveTo(width, 0, width, r);
  ctx.lineTo(width, height - r);
  ctx.quadraticCurveTo(width, height, width - r, height);
  ctx.lineTo(r, height);
  ctx.quadraticCurveTo(0, height, 0, height - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function zoomAt(stage: Konva.Stage, pointerX: number, pointerY: number, factor: number): void {
  const oldScale = stage.scaleX();
  const nextScale = clamp(oldScale * factor, MIN_SCALE, MAX_SCALE);
  if (nextScale === oldScale) return;

  const worldX = (pointerX - stage.x()) / oldScale;
  const worldY = (pointerY - stage.y()) / oldScale;
  stage.scale({ x: nextScale, y: nextScale });
  stage.position({ x: pointerX - worldX * nextScale, y: pointerY - worldY * nextScale });
  stage.batchDraw();
}

/** 节点当前几何；拖动/缩放后以 Konva 节点的实际位置和缩放为准。 */
function itemBox(item: ImageSummary, node: BuiltItemNode | undefined): Bounds {
  const group = node?.group;
  return {
    x: group?.x() ?? item.position_x,
    y: group?.y() ?? item.position_y,
    width: item.width * Math.abs(group?.scaleX() ?? 1),
    height: item.height * Math.abs(group?.scaleY() ?? 1),
  };
}

function unionBounds(boxes: readonly Bounds[], padding: number): Bounds | null {
  if (boxes.length === 0) return null;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const box of boxes) {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }

  return {
    x: minX - padding,
    y: minY - padding,
    width: maxX - minX + padding * 2,
    height: maxY - minY + padding * 2,
  };
}

function groupBoundsOfNodes(
  group: ImageSummary[],
  itemNodes: Map<string, ItemNode>,
  padding = GROUP_PADDING,
): Bounds | null {
  return unionBounds(
    group.map((item) => itemBox(item, itemNodes.get(item.id))),
    padding,
  );
}

function allBoundsOfNodes(
  items: readonly ImageSummary[],
  itemNodes: Map<string, ItemNode>,
): Bounds | null {
  return unionBounds(
    items.map((item) => itemBox(item, itemNodes.get(item.id))),
    0,
  );
}

function findGroupIndex(itemId: string, groups: readonly ImageSummary[][]): number | null {
  for (let index = 0; index < groups.length; index += 1) {
    const group = groups[index];
    if (group?.some((item) => item.id === itemId)) return index;
  }
  return null;
}

function buildItemNode(
  item: ImageSummary,
  stage: Konva.Stage,
  editable: boolean,
  isCurrent: () => boolean,
  redraw: () => void,
  onSelect: (item: ImageSummary) => void,
  onGeometryChange: () => void,
  onCommit: (node: BuiltItemNode) => void,
): BuiltItemNode {
  const group = new Konva.Group({
    x: item.position_x,
    y: item.position_y,
    draggable: editable,
    name: 'object',
  });

  const background = new Konva.Rect({
    width: item.width,
    height: item.height,
    cornerRadius: 3,
    fill: '#f8fafc',
    listening: false,
  });
  group.add(background);

  const clip = new Konva.Group({
    clipFunc: (ctx) => roundedRectPath(ctx, item.width, item.height, 4),
  });
  group.add(clip);

  if (item.url) {
    const image = new Konva.Image({
      x: 0,
      y: 0,
      width: item.width,
      height: item.height,
      image: undefined,
      listening: false,
    });
    clip.add(image);

    requestImage(item.url, (result) => {
      if (!isCurrent()) return;
      if (result === 'error') {
        image.destroy();
        clip.add(buildPlaceholder(item));
      } else {
        image.image(result);
      }
      redraw();
    });
  } else {
    clip.add(buildPlaceholder(item));
  }

  const border = new Konva.Rect({
    width: item.width,
    height: item.height,
    cornerRadius: 3,
    stroke: 'rgba(100, 116, 139, 0.35)',
    strokeWidth: 1,
    strokeScaleEnabled: false,
    listening: false,
  });
  group.add(border);

  // 透明命中区放在最上层；锁定时关闭 listening，点击会穿透到下面的组命中区。
  const hit = new Konva.Rect({
    x: 0,
    y: 0,
    width: item.width,
    height: item.height,
    fill: 'rgba(0, 0, 0, 0.001)',
    listening: editable,
  });
  group.add(hit);

  const node: BuiltItemNode = { group, hit, item };

  hit.on('click tap', (event) => {
    event.cancelBubble = true;
    onSelect(item);
  });
  hit.on('mouseenter', () => {
    stage.container().style.cursor = 'move';
  });
  hit.on('mouseleave', () => {
    stage.container().style.cursor = 'grab';
  });

  group.on('dragstart', () => {
    stage.container().style.cursor = 'grabbing';
  });
  group.on('dragmove', onGeometryChange);
  group.on('dragend', () => {
    stage.container().style.cursor = 'grab';
    onGeometryChange();
    onCommit(node);
  });

  return node;
}

function buildPlaceholder(item: ImageSummary): Konva.Rect {
  const rect = new Konva.Rect({
    width: item.width,
    height: item.height,
    listening: false,
  });

  const bgcolor = imageBackgroundColor(item);
  if (bgcolor) {
    rect.fill(bgcolor);
  } else {
    rect.fillLinearGradientStartPoint({ x: 0, y: 0 });
    rect.fillLinearGradientEndPoint({ x: item.width, y: item.height });
    rect.fillLinearGradientColorStops([0, '#f8fafc', 1, '#e7eef7']);
  }

  return rect;
}

/** 节点名字。标签保持屏幕字号，缩放到看得清时才显示，避免总览时糊成一团。 */
function drawItemName(
  item: ImageSummary,
  node: BuiltItemNode,
  layer: Konva.Layer,
  jobs: ScaleJob[],
): Konva.Group {
  const name = item.name || item.id;
  const container = new Konva.Group({ listening: false, visible: false });
  const background = new Konva.Rect({
    fill: 'rgba(15, 23, 42, 0.78)',
    cornerRadius: 3,
    height: 17,
    width: 1,
    listening: false,
  });
  const text = new Konva.Text({
    text: '',
    fontFamily: FONT_FAMILY,
    fontSize: 11,
    fill: '#ffffff',
    x: 5,
    y: 3,
    listening: false,
  });
  container.add(background);
  container.add(text);
  layer.add(container);

  jobs.push((scale) => {
    const group = node.group;
    const screenWidth = item.width * Math.abs(group.scaleX()) * scale;
    const screenHeight = item.height * Math.abs(group.scaleY()) * scale;
    if (screenWidth < 40 || screenHeight < 20) {
      container.visible(false);
      return;
    }

    const inverse = 1 / scale;
    const maxChipWidth = Math.max(18, screenWidth - 8);
    const maxTextWidth = Math.max(1, maxChipWidth - 10);
    const display = ellipsize(name, maxTextWidth, 11);

    text.text(display);
    background.width(Math.ceil(Math.min(maxTextWidth, text.width()) + 10));
    container.setAttrs({
      x: group.x() + 4 * inverse,
      y: group.y() + 4 * inverse,
      scaleX: inverse,
      scaleY: inverse,
      visible: true,
    });
  });

  return container;
}

/** 选中组时把属于该组的节点和节点名整体移到置顶层；取消选中后归还原层。 */
function moveSelectedGroupNodes(
  selectedLayer: Konva.Layer,
  itemLayer: Konva.Layer,
  itemLabelLayer: Konva.Layer,
  group: readonly ImageSummary[],
  itemNodes: Map<string, ItemNode>,
): void {
  // moveTo 会放到目标层顶部；倒序移动后保持组内原有节点叠放顺序。
  for (const item of [...group].reverse()) {
    const node = itemNodes.get(item.id);
    if (!node) continue;
    node.group.moveTo(selectedLayer);
  }
  for (const item of [...group].reverse()) {
    const node = itemNodes.get(item.id);
    if (!node) continue;
    node.label.moveTo(selectedLayer);
  }
}

function returnSelectedGroupNodes(
  selectedLayer: Konva.Layer,
  itemLayer: Konva.Layer,
  itemLabelLayer: Konva.Layer,
  itemNodes: Map<string, ItemNode>,
): void {
  for (const node of itemNodes.values()) {
    if (node.group.getParent() === selectedLayer) node.group.moveTo(itemLayer);
    if (node.label.getParent() === selectedLayer) node.label.moveTo(itemLabelLayer);
  }
}

function buildGroupEntries(
  groups: readonly ImageSummary[][],
  itemNodes: Map<string, ItemNode>,
): GroupEntry[] {
  const entries: GroupEntry[] = [];
  groups.forEach((group, index) => {
    const bounds = groupBoundsOfNodes(group, itemNodes);
    if (!bounds) return;
    entries.push({ index, group, bounds, area: bounds.width * bounds.height });
  });
  // 先画大组，再画小组：嵌套时小组框自然压在大组框上面。
  return entries.sort((a, b) => b.area - a.area);
}

function raiseSelected(entries: GroupEntry[], selected: number | null): GroupEntry[] {
  if (selected === null) return entries;
  const index = entries.findIndex((entry) => entry.index === selected);
  if (index < 0) return entries;
  const next = [...entries];
  const [entry] = next.splice(index, 1);
  if (entry) next.push(entry);
  return next;
}

function drawGroupFrame(
  entry: GroupEntry,
  selected: boolean,
  selectionActive: boolean,
  layer: Konva.Layer,
): Konva.Rect {
  const palette = groupPalette(entry.index);
  const attrs: Konva.RectConfig = {
    x: entry.bounds.x,
    y: entry.bounds.y,
    width: entry.bounds.width,
    height: entry.bounds.height,
    cornerRadius: 10,
    fill: selected ? palette.fillSelected : palette.fill,
    stroke: selected ? palette.strokeSelected : palette.stroke,
    strokeWidth: selected ? 3 : 1.25,
    strokeScaleEnabled: false,
    opacity: selected || !selectionActive ? 1 : 0.4,
    listening: false,
  };
  if (selected) {
    attrs.shadowColor = palette.strokeSelected;
    attrs.shadowBlur = 12;
    attrs.shadowOpacity = 0.38;
  }
  const frame = new Konva.Rect(attrs);
  layer.add(frame);
  return frame;
}

function drawGroupHit(
  entry: GroupEntry,
  layer: Konva.Layer,
  stage: Konva.Stage,
  onSelect: (index: number) => void,
): void {
  const hit = new Konva.Rect({
    x: entry.bounds.x,
    y: entry.bounds.y,
    width: entry.bounds.width,
    height: entry.bounds.height,
    cornerRadius: 10,
    fill: 'rgba(0, 0, 0, 0.001)',
  });

  hit.on('click tap', (event) => {
    event.cancelBubble = true;
    onSelect(entry.index);
  });
  hit.on('mouseenter', () => {
    stage.container().style.cursor = 'pointer';
  });
  hit.on('mouseleave', () => {
    stage.container().style.cursor = 'grab';
  });

  layer.add(hit);
}

function drawGroupLabel(
  entry: GroupEntry,
  selected: boolean,
  selectionActive: boolean,
  layer: Konva.Layer,
  jobs: ScaleJob[],
): Konva.Group {
  const palette = groupPalette(entry.index);
  const title = `组 ${entry.index + 1}`;
  const container = new Konva.Group({
    listening: false,
    opacity: selected || !selectionActive ? 1 : 0.55,
  });
  const background = new Konva.Rect({
    fill: selected ? palette.strokeSelected : palette.labelBg,
    cornerRadius: 4,
    height: 20,
    width: 1,
    listening: false,
  });
  const text = new Konva.Text({
    text: title,
    fontFamily: FONT_FAMILY,
    fontSize: 12,
    fontStyle: 'bold',
    fill: '#ffffff',
    x: 7,
    y: 4,
    listening: false,
  });
  container.add(background);
  container.add(text);
  layer.add(container);

  jobs.push((scale) => {
    const inverse = 1 / scale;
    text.text(title);
    background.width(Math.ceil(text.width() + 14));
    container.setAttrs({
      x: entry.bounds.x + inverse,
      y: entry.bounds.y - (selected ? 24 : 22) * inverse,
      scaleX: inverse,
      scaleY: inverse,
    });
  });

  return container;
}

export const GroupBoard = forwardRef<GroupBoardHandle, GroupBoardProps>(
  function GroupBoard(props, ref) {
    const containerRef = useRef<HTMLDivElement>(null);
    const stageRef = useRef<Konva.Stage | null>(null);
    const groupHitLayerRef = useRef<Konva.Layer | null>(null);
    const itemLayerRef = useRef<Konva.Layer | null>(null);
    const frameLayerRef = useRef<Konva.Layer | null>(null);
    const itemLabelLayerRef = useRef<Konva.Layer | null>(null);
    const groupLabelLayerRef = useRef<Konva.Layer | null>(null);
    const selectedGroupLayerRef = useRef<Konva.Layer | null>(null);
    const selectedFrameRef = useRef<Konva.Rect | null>(null);
    const selectedGroupLabelRef = useRef<Konva.Group | null>(null);
    const raisedSelectionRef = useRef<{ index: number | null; signature: string }>({
      index: null,
      signature: '',
    });
    const transformerLayerRef = useRef<Konva.Layer | null>(null);
    const transformerRef = useRef<Konva.Transformer | null>(null);

    const propsRef: MutableRefObject<GroupBoardProps> = useRef(props);
    const itemsRef = useRef(props.items);
    const groupsRef = useRef(props.groups);
    const itemNodesRef = useRef(new Map<string, ItemNode>());
    const itemScaleJobs = useRef<ScaleJob[]>([]);
    const groupScaleJobs = useRef<ScaleJob[]>([]);
    const itemGeneration = useRef(0);
    const selectedItemIdRef = useRef<string | null>(null);
    const groupRenderRaf = useRef<number | null>(null);

    propsRef.current = props;
    itemsRef.current = props.items;
    groupsRef.current = props.groups;

    const applyScales = useCallback(() => {
      const stage = stageRef.current;
      if (!stage) return;
      const scale = stage.scaleX();
      for (const job of itemScaleJobs.current) job(scale);
      for (const job of groupScaleJobs.current) job(scale);
    }, []);

    const clearItemSelection = useCallback(() => {
      if (selectedItemIdRef.current !== null) {
        propsRef.current.onSelectedItemIdChange(null);
      }
      selectedItemIdRef.current = null;
      const transformer = transformerRef.current;
      if (transformer) {
        transformer.nodes([]);
        transformer.forceUpdate();
      }
      transformerLayerRef.current?.batchDraw();
    }, []);

    const selectItem = useCallback((item: ImageSummary) => {
      if (propsRef.current.locked) return;
      const node = itemNodesRef.current.get(item.id);
      if (!node) return;

      selectedItemIdRef.current = item.id;
      propsRef.current.onSelectedItemIdChange(item.id);
      const transformer = transformerRef.current;
      if (transformer) {
        transformer.nodes([node.group]);
        transformer.forceUpdate();
      }
      transformerLayerRef.current?.batchDraw();
      propsRef.current.onSelectGroup(findGroupIndex(item.id, groupsRef.current));
    }, []);

    const renderGroups = useCallback(() => {
      const stage = stageRef.current;
      const hitLayer = groupHitLayerRef.current;
      const frameLayer = frameLayerRef.current;
      const labelLayer = groupLabelLayerRef.current;
      const selectedLayer = selectedGroupLayerRef.current;
      const itemLayer = itemLayerRef.current;
      const itemLabelLayer = itemLabelLayerRef.current;
      if (
        !stage ||
        !hitLayer ||
        !frameLayer ||
        !labelLayer ||
        !selectedLayer ||
        !itemLayer ||
        !itemLabelLayer
      )
        return;

      // 侧栏切到别的组时，清掉不属于当前高亮组的节点选中框。
      const selectedItemId = selectedItemIdRef.current;
      if (selectedItemId !== null) {
        const selectedItemGroup = findGroupIndex(selectedItemId, groupsRef.current);
        if (selectedItemGroup !== propsRef.current.selectedGroup) clearItemSelection();
      }

      hitLayer.destroyChildren();
      frameLayer.destroyChildren();
      labelLayer.destroyChildren();
      groupScaleJobs.current = [];

      const entries = buildGroupEntries(propsRef.current.groups, itemNodesRef.current);
      const selected = propsRef.current.selectedGroup;
      const selectionActive = selected !== null;
      const visualEntries = raiseSelected(entries, selected);
      const selectedEntry =
        selected === null ? undefined : entries.find((entry) => entry.index === selected);
      const signature = selectedEntry ? selectedEntry.group.map((item) => item.id).join('\0') : '';
      const raised = raisedSelectionRef.current;
      const shouldMoveItems = selected !== null && raised.signature !== signature;
      if (raised.index !== null && (selected === null || raised.signature !== signature)) {
        returnSelectedGroupNodes(selectedLayer, itemLayer, itemLabelLayer, itemNodesRef.current);
        selectedLayer.destroyChildren();
        selectedFrameRef.current = null;
        selectedGroupLabelRef.current = null;
      } else {
        selectedFrameRef.current?.destroy();
        selectedGroupLabelRef.current?.destroy();
      }

      const normalEntries = visualEntries.filter((entry) => entry.index !== selected);
      const selectGroup = (index: number) => {
        clearItemSelection();
        propsRef.current.onSelectGroup(index);
      };

      for (const entry of normalEntries) {
        drawGroupFrame(entry, false, selectionActive, frameLayer);
      }
      for (const entry of visualEntries) {
        drawGroupHit(entry, hitLayer, stage, selectGroup);
      }
      for (const entry of normalEntries) {
        drawGroupLabel(entry, false, selectionActive, labelLayer, groupScaleJobs.current);
      }

      // 组框、节点、节点名和组标签都放进置顶层，保证整组压在其他组之上。
      if (selectedEntry) {
        const frame = drawGroupFrame(selectedEntry, true, selectionActive, selectedLayer);
        // 拖动中的同一组不跨层移动，避免打断 Konva 的 drag 事件。
        if (!shouldMoveItems) frame.moveToBottom();
        else
          moveSelectedGroupNodes(
            selectedLayer,
            itemLayer,
            itemLabelLayer,
            selectedEntry.group,
            itemNodesRef.current,
          );
        selectedFrameRef.current = frame;
        selectedGroupLabelRef.current = drawGroupLabel(
          selectedEntry,
          true,
          selectionActive,
          selectedLayer,
          groupScaleJobs.current,
        );
      }
      raisedSelectionRef.current = { index: selected, signature };

      applyScales();
      hitLayer.batchDraw();
      frameLayer.batchDraw();
      labelLayer.batchDraw();
      selectedLayer.batchDraw();
    }, [applyScales, clearItemSelection]);

    const scheduleGroupRender = useCallback(() => {
      if (groupRenderRaf.current !== null) return;
      groupRenderRaf.current = requestAnimationFrame(() => {
        groupRenderRaf.current = null;
        renderGroups();
      });
    }, [renderGroups]);

    const refreshGeometry = useCallback(() => {
      applyScales();
      transformerRef.current?.forceUpdate();
      transformerLayerRef.current?.batchDraw();
      scheduleGroupRender();
    }, [applyScales, scheduleGroupRender]);

    /** 缩放只改变视口；组几何没变，不需要重建组框和命中区。 */
    const refreshStageScale = useCallback(() => {
      applyScales();
      itemLabelLayerRef.current?.batchDraw();
      groupLabelLayerRef.current?.batchDraw();
      const transformer = transformerRef.current;
      if (transformer && transformer.nodes().length > 0) {
        transformer.forceUpdate();
        transformerLayerRef.current?.batchDraw();
      }
    }, [applyScales]);

    const commitItemGeometry = useCallback((node: BuiltItemNode) => {
      const bounds = itemBox(node.item, node);
      const next = itemsRef.current.map((item) =>
        item.id === node.item.id
          ? {
              ...item,
              position_x: bounds.x,
              position_y: bounds.y,
              width: bounds.width,
              height: bounds.height,
            }
          : item,
      );
      propsRef.current.onItemsChange(next);
    }, []);

    const commitSelectedGeometry = useCallback(() => {
      const id = selectedItemIdRef.current;
      const node = id ? itemNodesRef.current.get(id) : undefined;
      if (node) commitItemGeometry(node);
    }, [commitItemGeometry]);

    const fitBounds = useCallback(
      (bounds: Bounds) => {
        const stage = stageRef.current;
        if (!stage) return;

        const width = stage.width();
        const height = stage.height();
        const scale = clamp(
          Math.min(
            (width - FIT_PADDING * 2) / Math.max(bounds.width, 1),
            (height - FIT_PADDING * 2) / Math.max(bounds.height, 1),
          ),
          MIN_SCALE,
          MAX_SCALE,
        );
        const x = (width - bounds.width * scale) / 2 - bounds.x * scale;
        const y = (height - bounds.height * scale) / 2 - bounds.y * scale;

        stage.scale({ x: scale, y: scale });
        stage.position({ x, y });
        stage.batchDraw();
        propsRef.current.onZoomChange(scale);
        applyScales();
      },
      [applyScales],
    );

    const fitInitial = useCallback(() => {
      const groups = groupsRef.current;
      const items = itemsRef.current;
      const first = groups[0];
      // 大项目总览时组框和名字都不可读，先聚焦首组；小项目直接看全貌。
      if (first && (groups.length > 3 || items.length > 40)) {
        const bounds = groupBoundsOfNodes(first, itemNodesRef.current);
        if (bounds) fitBounds(bounds);
        return;
      }
      const bounds = allBoundsOfNodes(items, itemNodesRef.current);
      if (bounds) fitBounds(bounds);
    }, [fitBounds]);

    const zoomBy = useCallback(
      (factor: number) => {
        const stage = stageRef.current;
        if (!stage) return;
        zoomAt(stage, stage.width() / 2, stage.height() / 2, factor);
        propsRef.current.onZoomChange(stage.scaleX());
        applyScales();
      },
      [applyScales],
    );

    useImperativeHandle(
      ref,
      () => ({
        fitAll: () => {
          const bounds = allBoundsOfNodes(itemsRef.current, itemNodesRef.current);
          if (bounds) fitBounds(bounds);
        },
        fitInitial,
        fitGroup: (index: number) => {
          const group = groupsRef.current[index];
          if (!group) return;
          const bounds = groupBoundsOfNodes(group, itemNodesRef.current);
          if (bounds) fitBounds(bounds);
        },
        zoomBy,
      }),
      [fitBounds, fitInitial, zoomBy],
    );

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const stage = new Konva.Stage({
        container,
        width: container.clientWidth || 800,
        height: container.clientHeight || 600,
        draggable: true,
      });

      const groupHitLayer = new Konva.Layer();
      const itemLayer = new Konva.Layer();
      const frameLayer = new Konva.Layer();
      const itemLabelLayer = new Konva.Layer();
      const groupLabelLayer = new Konva.Layer();
      const selectedGroupLayer = new Konva.Layer();
      const guideLayer = new Konva.Layer();
      const transformerLayer = new Konva.Layer();

      stage.add(
        groupHitLayer,
        itemLayer,
        frameLayer,
        itemLabelLayer,
        groupLabelLayer,
        selectedGroupLayer,
        guideLayer,
        transformerLayer,
      );
      attachAlignmentGuides(stage, guideLayer);

      const transformer = new Konva.Transformer({
        rotateEnabled: false,
        keepRatio: false,
        flipEnabled: false,
        ignoreStroke: true,
        borderStroke: '#0284c7',
        anchorStroke: '#0284c7',
        anchorFill: '#ffffff',
        anchorSize: 9,
        anchorCornerRadius: 2,
        padding: 0,
        enabledAnchors: TRANSFORM_ANCHORS,
        boundBoxFunc: (_oldBox, newBox) => ({
          ...newBox,
          width: Math.max(MIN_NODE_SIZE, newBox.width),
          height: Math.max(MIN_NODE_SIZE, newBox.height),
        }),
      });
      transformerLayer.add(transformer);
      transformer.on('transform', refreshGeometry);
      transformer.on('transformend', () => {
        refreshGeometry();
        commitSelectedGeometry();
      });

      stage.on('wheel', (event) => {
        event.evt.preventDefault();
        const pointer = stage.getPointerPosition();
        if (!pointer) return;
        zoomAt(stage, pointer.x, pointer.y, Math.exp(-event.evt.deltaY * 0.0015));
        propsRef.current.onZoomChange(stage.scaleX());
        refreshStageScale();
      });

      stage.on('click tap', (event) => {
        if (event.target !== stage) return;
        clearItemSelection();
        propsRef.current.onSelectGroup(null);
      });

      stage.on('dblclick dbltap', (event) => {
        if (event.target !== stage || propsRef.current.locked) return;
        const pointer = stage.getRelativePointerPosition();
        if (pointer) propsRef.current.onCreateItem({ x: pointer.x, y: pointer.y });
      });

      stage.on('dragstart', () => {
        container.style.cursor = 'grabbing';
      });
      stage.on('dragend', () => {
        container.style.cursor = 'grab';
      });

      const resize = () => {
        const width = container.clientWidth;
        const height = container.clientHeight;
        if (width <= 0 || height <= 0) return;
        const oldWidth = stage.width();
        const oldHeight = stage.height();
        stage.size({ width, height });
        const dx = (width - oldWidth) / 2;
        const dy = (height - oldHeight) / 2;
        if (dx !== 0 || dy !== 0) {
          stage.position({ x: stage.x() + dx, y: stage.y() + dy });
        }
        stage.batchDraw();
      };

      const observer = new ResizeObserver(resize);
      observer.observe(container);

      stageRef.current = stage;
      groupHitLayerRef.current = groupHitLayer;
      itemLayerRef.current = itemLayer;
      frameLayerRef.current = frameLayer;
      itemLabelLayerRef.current = itemLabelLayer;
      groupLabelLayerRef.current = groupLabelLayer;
      selectedGroupLayerRef.current = selectedGroupLayer;
      transformerLayerRef.current = transformerLayer;
      transformerRef.current = transformer;

      return () => {
        observer.disconnect();
        if (groupRenderRaf.current !== null) {
          cancelAnimationFrame(groupRenderRaf.current);
          groupRenderRaf.current = null;
        }
        stage.destroy();
        stageRef.current = null;
        groupHitLayerRef.current = null;
        itemLayerRef.current = null;
        frameLayerRef.current = null;
        itemLabelLayerRef.current = null;
        groupLabelLayerRef.current = null;
        selectedGroupLayerRef.current = null;
        transformerLayerRef.current = null;
        transformerRef.current = null;
      };
    }, [clearItemSelection, commitSelectedGeometry, refreshGeometry]);

    useEffect(() => {
      for (const node of itemNodesRef.current.values()) {
        node.group.draggable(!props.locked);
        node.hit.listening(!props.locked);
      }
      if (props.locked) clearItemSelection();
      itemLayerRef.current?.batchDraw();
    }, [props.locked, clearItemSelection]);

    useEffect(() => {
      const stage = stageRef.current;
      const layer = itemLayerRef.current;
      const labelLayer = itemLabelLayerRef.current;
      if (!stage || !layer || !labelLayer) return;

      const generation = ++itemGeneration.current;
      clearItemSelection();
      const selectedLayer = selectedGroupLayerRef.current;
      if (selectedLayer) {
        returnSelectedGroupNodes(selectedLayer, layer, labelLayer, itemNodesRef.current);
        selectedLayer.destroyChildren();
        selectedFrameRef.current = null;
        selectedGroupLabelRef.current = null;
        raisedSelectionRef.current = { index: null, signature: '' };
      }
      layer.destroyChildren();
      labelLayer.destroyChildren();
      itemNodesRef.current.clear();
      itemScaleJobs.current = [];

      const isCurrent = () => generation === itemGeneration.current;
      const redraw = () => layer.batchDraw();

      for (const item of props.items) {
        const node = buildItemNode(
          item,
          stage,
          !propsRef.current.locked,
          isCurrent,
          redraw,
          selectItem,
          refreshGeometry,
          commitItemGeometry,
        );
        const label = drawItemName(item, node, labelLayer, itemScaleJobs.current);
        itemNodesRef.current.set(item.id, { ...node, label });
        layer.add(node.group);
      }

      applyScales();
      layer.batchDraw();
      labelLayer.batchDraw();
    }, [
      props.items,
      applyScales,
      clearItemSelection,
      commitItemGeometry,
      refreshGeometry,
      selectItem,
    ]);

    useEffect(() => {
      renderGroups();
    }, [props.groups, props.selectedGroup, renderGroups]);

    useEffect(() => {
      if (props.fitSignal > 0) fitInitial();
    }, [props.fitSignal, fitInitial]);

    return <div ref={containerRef} className="group-board" />;
  },
);
