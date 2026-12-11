import Konva from 'konva';
import { forwardRef, type MutableRefObject, useEffect, useImperativeHandle, useRef } from 'react';
import type { BoardBlock, PartitionResult, Rect } from './layout';

export interface KonvaBoardHandle {
  fit: () => void;
  resetView: () => void;
  zoomBy: (factor: number) => void;
}

interface KonvaBoardProps {
  items: Rect[];
  result: PartitionResult | null;
  blocks: BoardBlock[];
  blockPadding: number;
  selectedId: string | null;
  gridSize: number;
  snapEnabled: boolean;
  fitSignal: number;
  onSelect: (id: string | null) => void;
  onChangeItem: (id: string, patch: Partial<Rect>) => void;
  onZoomChange: (percent: number) => void;
}

interface ItemNode {
  group: Konva.Group;
  rect: Konva.Rect;
  title: Konva.Text;
  sub: Konva.Text;
}

interface BaseView {
  scale: number;
  x: number;
  y: number;
}

// 官方开关：让 Konva 自己的拖拽（Transformer 缩放锚点）在指针移出画布后
// 依然能收到 pointermove / pointerup，而不是一离开容器就断掉。
Konva.capturePointerEventsEnabled = true;

const ANCHORS = [
  'top-left',
  'top-center',
  'top-right',
  'middle-right',
  'bottom-right',
  'bottom-center',
  'bottom-left',
  'middle-left',
];
let altPressed = false;

export const KonvaBoard = forwardRef<KonvaBoardHandle, KonvaBoardProps>(
  function KonvaBoard(props, ref) {
    const containerRef = useRef<HTMLDivElement>(null);
    const stageRef = useRef<Konva.Stage | null>(null);
    const gridLayerRef = useRef<Konva.Layer | null>(null);
    const guideLayerRef = useRef<Konva.Layer | null>(null);
    const blockLayerRef = useRef<Konva.Layer | null>(null);
    const itemLayerRef = useRef<Konva.Layer | null>(null);
    const overlayLayerRef = useRef<Konva.Layer | null>(null);
    const transformerRef = useRef<Konva.Transformer | null>(null);
    const itemNodesRef = useRef(new Map<string, ItemNode>());
    const baseViewRef = useRef<BaseView | null>(null);
    const propsRef = useRef(props);
    const didPanRef = useRef(false);

    propsRef.current = props;

    useEffect(() => {
      const onKeyDown = (event: KeyboardEvent) => {
        altPressed = event.altKey;
      };
      const onKeyUp = (event: KeyboardEvent) => {
        altPressed = event.altKey;
      };
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
      };
    }, []);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const stage = new Konva.Stage({
        container,
        width: container.clientWidth || 800,
        height: container.clientHeight || 600,
      });
      const gridLayer = new Konva.Layer({ listening: false });
      const guideLayer = new Konva.Layer({ listening: false });
      const blockLayer = new Konva.Layer({ listening: false });
      const itemLayer = new Konva.Layer();
      const overlayLayer = new Konva.Layer();

      const gridShape = new Konva.Shape({
        listening: false,
        sceneFunc(context) {
          drawGridLines(context, stage, propsRef.current.gridSize);
        },
      });
      gridLayer.add(gridShape);

      const transformer = new Konva.Transformer({
        rotateEnabled: false,
        keepRatio: false,
        flipEnabled: false,
        ignoreStroke: true,
        borderStroke: '#0284c7',
        anchorStroke: '#0284c7',
        anchorFill: '#fff',
        anchorSize: 10,
        anchorCornerRadius: 2,
        padding: 0,
        enabledAnchors: ANCHORS,
        boundBoxFunc(_oldBox, newBox) {
          const step = propsRef.current.snapEnabled && !altPressed ? propsRef.current.gridSize : 1;
          const x = snap(newBox.x, step);
          const y = snap(newBox.y, step);
          const width = Math.max(10, snap(newBox.width, step));
          const height = Math.max(10, snap(newBox.height, step));
          return { ...newBox, x, y, width, height };
        },
      });
      overlayLayer.add(transformer);

      stage.add(gridLayer);
      stage.add(guideLayer);
      stage.add(blockLayer);
      stage.add(itemLayer);
      stage.add(overlayLayer);

      stageRef.current = stage;
      (window as Window & { __layoutStage?: Konva.Stage }).__layoutStage = stage;
      gridLayerRef.current = gridLayer;
      guideLayerRef.current = guideLayer;
      blockLayerRef.current = blockLayer;
      itemLayerRef.current = itemLayer;
      overlayLayerRef.current = overlayLayer;
      transformerRef.current = transformer;

      const drawGrid = () => gridLayer.batchDraw();
      const updateZoom = () => {
        const base = baseViewRef.current?.scale ?? stage.scaleX();
        propsRef.current.onZoomChange(Math.round((stage.scaleX() / base) * 100));
      };

      const fit = () => {
        const items = propsRef.current.items;
        const width = stage.width();
        const height = stage.height();
        if (items.length === 0) {
          stage.scale({ x: 1, y: 1 });
          stage.position({ x: width / 2, y: height / 2 });
          baseViewRef.current = { scale: 1, x: stage.x(), y: stage.y() };
          drawGrid();
          updateZoom();
          return;
        }

        const bounds = boundsOf(items);
        const padding = 48;
        const scale = Math.max(
          0.01,
          Math.min(
            (width - padding * 2) / Math.max(1, bounds.w),
            (height - padding * 2) / Math.max(1, bounds.h),
          ),
        );
        stage.scale({ x: scale, y: scale });
        stage.position({
          x: (width - bounds.w * scale) / 2 - bounds.x * scale,
          y: (height - bounds.h * scale) / 2 - bounds.y * scale,
        });
        baseViewRef.current = { scale, x: stage.x(), y: stage.y() };
        drawGrid();
        drawGuides(stage, guideLayer, propsRef.current.items, propsRef.current.result);
        drawBlocks(
          stage,
          blockLayerRef.current,
          propsRef.current.blocks,
          propsRef.current.blockPadding,
        );
        updateZoom();
      };

      const resetView = () => {
        const base = baseViewRef.current;
        if (!base) return;
        stage.scale({ x: base.scale, y: base.scale });
        stage.position({ x: base.x, y: base.y });
        drawGrid();
        drawGuides(stage, guideLayer, propsRef.current.items, propsRef.current.result);
        drawBlocks(
          stage,
          blockLayerRef.current,
          propsRef.current.blocks,
          propsRef.current.blockPadding,
        );
        updateZoom();
      };

      const zoomAt = (screenX: number, screenY: number, factor: number) => {
        const oldScale = stage.scaleX();
        const base = baseViewRef.current?.scale ?? oldScale;
        const minScale = Math.max(0.01, base / 20);
        const maxScale = Math.min(24, Math.max(base * 20, 8));
        const nextScale = Math.max(minScale, Math.min(maxScale, oldScale * factor));
        const world = { x: (screenX - stage.x()) / oldScale, y: (screenY - stage.y()) / oldScale };
        stage.scale({ x: nextScale, y: nextScale });
        stage.position({ x: screenX - world.x * nextScale, y: screenY - world.y * nextScale });
        drawGrid();
        drawGuides(stage, guideLayer, propsRef.current.items, propsRef.current.result);
        drawBlocks(
          stage,
          blockLayerRef.current,
          propsRef.current.blocks,
          propsRef.current.blockPadding,
        );
        updateZoom();
      };

      const zoomBy = (factor: number) => zoomAt(stage.width() / 2, stage.height() / 2, factor);

      stage.on('wheel', (event) => {
        event.evt.preventDefault();
        const pointer = stage.getPointerPosition();
        if (!pointer) return;
        zoomAt(pointer.x, pointer.y, Math.exp(-event.evt.deltaY * 0.0015));
      });

      stage.on('click tap', (event) => {
        if (didPanRef.current) {
          didPanRef.current = false;
          return;
        }
        if (event.target === stage) propsRef.current.onSelect(null);
      });

      syncNodes(
        stage,
        itemLayer,
        propsRef.current.items,
        propsRef.current.result,
        itemNodesRef,
        transformerRef,
        propsRef,
      );
      syncSelection(transformer, itemNodesRef, propsRef.current.selectedId, overlayLayer);
      fit();

      // 注意：Konva 每个 layer 都是一个独立 canvas，且是平铺的兄弟节点，
      // 最上层的 canvas 会吃掉 pointerdown，不会冒泡到第一个 canvas。
      // 所以这里直接用 Konva 的 pointerdown 事件，而不是给某个 canvas 绑原生监听。
      const onPointerDown = (event: Konva.KonvaEventObject<Event>) => {
        const native = event.evt as PointerEvent;
        if (native.button !== 0) return;

        let node: Konva.Node | null = event.target;
        while (node && node !== stage) {
          if (node.hasName('item')) break;
          node = node.getParent();
        }

        if (node && node !== stage) {
          const group = node as Konva.Group;
          propsRef.current.onSelect(group.id());
          startItemDrag(
            native,
            group,
            stage,
            stage.content,
            stage.container().getBoundingClientRect(),
            propsRef,
          );
          return;
        }

        // Transformer 控制点等 overlay 不启动平移，避免和缩放冲突。
        if (event.target !== stage) return;

        didPanRef.current = false;
        startPan(
          native,
          stage,
          stage.content,
          () => {
            didPanRef.current = true;
            drawGrid();
          },
          () => propsRef.current.onSelect(null),
        );
      };
      stage.on('pointerdown', onPointerDown);

      const resizeObserver = new ResizeObserver(() => {
        stage.width(container.clientWidth || 800);
        stage.height(container.clientHeight || 600);
        fit();
      });
      resizeObserver.observe(container);

      return () => {
        stage.off('pointerdown', onPointerDown);
        resizeObserver.disconnect();
        stage.destroy();
        delete (window as Window & { __layoutStage?: Konva.Stage }).__layoutStage;
        stageRef.current = null;
        gridLayerRef.current = null;
        guideLayerRef.current = null;
        blockLayerRef.current = null;
        itemLayerRef.current = null;
        overlayLayerRef.current = null;
        transformerRef.current = null;
        itemNodesRef.current.clear();
      };
    }, []);

    useEffect(() => {
      const stage = stageRef.current;
      const itemLayer = itemLayerRef.current;
      if (!stage || !itemLayer) return;
      syncNodes(
        stage,
        itemLayer,
        props.items,
        props.result,
        itemNodesRef,
        transformerRef,
        propsRef,
      );
      syncSelection(
        transformerRef.current,
        itemNodesRef,
        props.selectedId,
        overlayLayerRef.current,
      );
      drawGuides(stage, guideLayerRef.current, props.items, props.result);
      drawBlocks(stage, blockLayerRef.current, props.blocks, props.blockPadding);
      stage.batchDraw();
    }, [props.items, props.result]);

    // 选中只更新 Transformer，不重设节点位置，避免打断 Konva 原生拖拽。
    useEffect(() => {
      syncSelection(
        transformerRef.current,
        itemNodesRef,
        props.selectedId,
        overlayLayerRef.current,
      );
    }, [props.selectedId]);

    useEffect(() => {
      const stage = stageRef.current;
      if (!stage) return;
      gridLayerRef.current?.batchDraw();
      drawGuides(stage, guideLayerRef.current, props.items, props.result);
    }, [props.gridSize, props.snapEnabled]);

    useEffect(() => {
      const stage = stageRef.current;
      if (!stage) return;
      drawBlocks(stage, blockLayerRef.current, props.blocks, props.blockPadding);
    }, [props.blocks, props.blockPadding]);

    useEffect(() => {
      if (props.fitSignal === 0) return;
      const frame = requestAnimationFrame(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const items = propsRef.current.items;
        if (items.length === 0) return;
        const bounds = boundsOf(items);
        const padding = 48;
        const scale = Math.max(
          0.01,
          Math.min(
            (stage.width() - padding * 2) / Math.max(1, bounds.w),
            (stage.height() - padding * 2) / Math.max(1, bounds.h),
          ),
        );
        stage.scale({ x: scale, y: scale });
        stage.position({
          x: (stage.width() - bounds.w * scale) / 2 - bounds.x * scale,
          y: (stage.height() - bounds.h * scale) / 2 - bounds.y * scale,
        });
        baseViewRef.current = { scale, x: stage.x(), y: stage.y() };
        gridLayerRef.current?.batchDraw();
        drawGuides(stage, guideLayerRef.current, propsRef.current.items, propsRef.current.result);
        drawBlocks(
          stage,
          blockLayerRef.current,
          propsRef.current.blocks,
          propsRef.current.blockPadding,
        );
        propsRef.current.onZoomChange(100);
      });
      return () => cancelAnimationFrame(frame);
    }, [props.fitSignal]);

    useImperativeHandle(ref, () => ({
      fit: () => {
        const stage = stageRef.current;
        if (!stage) return;
        const items = propsRef.current.items;
        const width = stage.width();
        const height = stage.height();
        if (items.length === 0) return;
        const bounds = boundsOf(items);
        const padding = 48;
        const scale = Math.max(
          0.01,
          Math.min(
            (width - padding * 2) / Math.max(1, bounds.w),
            (height - padding * 2) / Math.max(1, bounds.h),
          ),
        );
        stage.scale({ x: scale, y: scale });
        stage.position({
          x: (width - bounds.w * scale) / 2 - bounds.x * scale,
          y: (height - bounds.h * scale) / 2 - bounds.y * scale,
        });
        baseViewRef.current = { scale, x: stage.x(), y: stage.y() };
        gridLayerRef.current?.batchDraw();
        drawGuides(stage, guideLayerRef.current, items, propsRef.current.result);
        drawBlocks(
          stage,
          blockLayerRef.current,
          propsRef.current.blocks,
          propsRef.current.blockPadding,
        );
        propsRef.current.onZoomChange(100);
      },
      resetView: () => {
        const stage = stageRef.current;
        const base = baseViewRef.current;
        if (!stage || !base) return;
        stage.scale({ x: base.scale, y: base.scale });
        stage.position({ x: base.x, y: base.y });
        gridLayerRef.current?.batchDraw();
        drawGuides(stage, guideLayerRef.current, propsRef.current.items, propsRef.current.result);
        drawBlocks(
          stage,
          blockLayerRef.current,
          propsRef.current.blocks,
          propsRef.current.blockPadding,
        );
        propsRef.current.onZoomChange(100);
      },
      zoomBy: (factor: number) => {
        const stage = stageRef.current;
        if (!stage) return;
        const oldScale = stage.scaleX();
        const base = baseViewRef.current?.scale ?? oldScale;
        const minScale = Math.max(0.01, base / 20);
        const maxScale = Math.min(24, Math.max(base * 20, 8));
        const nextScale = Math.max(minScale, Math.min(maxScale, oldScale * factor));
        const cx = stage.width() / 2;
        const cy = stage.height() / 2;
        const world = { x: (cx - stage.x()) / oldScale, y: (cy - stage.y()) / oldScale };
        stage.scale({ x: nextScale, y: nextScale });
        stage.position({ x: cx - world.x * nextScale, y: cy - world.y * nextScale });
        gridLayerRef.current?.batchDraw();
        drawGuides(stage, guideLayerRef.current, propsRef.current.items, propsRef.current.result);
        drawBlocks(
          stage,
          blockLayerRef.current,
          propsRef.current.blocks,
          propsRef.current.blockPadding,
        );
        propsRef.current.onZoomChange(Math.round((nextScale / base) * 100));
      },
    }));

    return <div ref={containerRef} className="konva-host" />;
  },
);

function syncNodes(
  stage: Konva.Stage,
  layer: Konva.Layer,
  items: Rect[],
  result: PartitionResult | null,
  nodes: MutableRefObject<Map<string, ItemNode>>,
  transformerRef: MutableRefObject<Konva.Transformer | null>,
  propsRef: MutableRefObject<KonvaBoardProps>,
): void {
  const ids = new Set(items.map((item) => item.id));
  for (const [id, node] of nodes.current) {
    if (!ids.has(id)) {
      node.group.destroy();
      nodes.current.delete(id);
    }
  }

  for (const item of items) {
    let node = nodes.current.get(item.id);
    if (!node) {
      node = createNode(stage, layer, item, transformerRef, propsRef);
      nodes.current.set(item.id, node);
    }
    updateNode(node, item, result);
  }
  layer.batchDraw();
}

function createNode(
  stage: Konva.Stage,
  layer: Konva.Layer,
  item: Rect,
  transformerRef: MutableRefObject<Konva.Transformer | null>,
  propsRef: MutableRefObject<KonvaBoardProps>,
): ItemNode {
  const id = item.id;
  const group = new Konva.Group({ x: item.x, y: item.y, id, name: 'item' });
  const rect = new Konva.Rect({
    x: 0,
    y: 0,
    width: item.w,
    height: item.h,
    cornerRadius: 3,
    strokeWidth: 2,
    strokeScaleEnabled: false,
  });
  const title = new Konva.Text({
    x: 0,
    y: 0,
    width: item.w,
    align: 'center',
    fontStyle: 'bold',
    fontSize: 14,
    fill: '#1f2937',
    listening: false,
    wrap: 'none',
    ellipsis: true,
  });
  const sub = new Konva.Text({
    x: 0,
    y: 0,
    width: item.w,
    align: 'center',
    fontSize: 10,
    fontFamily: 'monospace',
    listening: false,
    wrap: 'none',
  });

  group.add(rect);
  group.add(title);
  group.add(sub);
  layer.add(group);

  rect.on('transformend', () => {
    const gx = group.x();
    const gy = group.y();
    const rx = rect.x();
    const ry = rect.y();
    const rawW = rect.width() * rect.scaleX();
    const rawH = rect.height() * rect.scaleY();
    const step = propsRef.current.snapEnabled && !altPressed ? propsRef.current.gridSize : 1;
    const x = snap(gx + rx, step);
    const y = snap(gy + ry, step);
    const w = Math.max(10, snap(rawW, step));
    const h = Math.max(10, snap(rawH, step));

    rect.scale({ x: 1, y: 1 });
    rect.position({ x: 0, y: 0 });
    rect.width(w);
    rect.height(h);
    group.position({ x, y });
    transformerRef.current?.forceUpdate();
    propsRef.current.onChangeItem(id, { x, y, w, h });
  });

  return { group, rect, title, sub };
}

type PointerDragHandler = (event: PointerEvent) => void;

/**
 * 拖拽的移动/结束都监听在 window 上，而不是画布元素本身。
 *
 * react-draggable、dnd-kit、interact.js 这些成熟的拖拽库都是这么做的：
 * 指针一旦按下，后续 pointermove / pointerup 就属于这次手势，不再属于某个元素。
 * 只监听 canvas 时，指针一离开画布就收不到事件，于是出现“拖出画布就停住”，
 * 在画布外松手更收不到 pointerup，回到画布就继续拖。
 *
 * 另外补两处兜底：
 * - 鼠标在窗口外松开时，浏览器可能一个 pointerup 都不派发；回到窗口后的第一次
 *   pointermove，buttons 已经是 0，据此立即结束手势。
 * - 窗口失焦 / 页面隐藏时直接结束，避免手势悬空。
 */
function listenPointerDrag(
  down: PointerEvent,
  onMove: PointerDragHandler,
  onEnd: (event: PointerEvent | null, moved: boolean) => void,
  captureTarget: Element | null,
): void {
  const pointerId = down.pointerId;
  let latest = down;
  let moved = false;
  let frame: number | null = null;
  let finished = false;

  const flush = () => {
    frame = null;
    onMove(latest);
  };

  const teardown = (): boolean => {
    if (finished) return false;
    finished = true;
    if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
    window.removeEventListener('pointermove', handleMove, true);
    window.removeEventListener('pointerup', handleUp, true);
    window.removeEventListener('pointercancel', handleCancel, true);
    window.removeEventListener('blur', handleBlur);
    document.removeEventListener('visibilitychange', handleVisibility);
    try {
      if (captureTarget?.hasPointerCapture(pointerId))
        captureTarget.releasePointerCapture(pointerId);
    } catch {
      // 捕获可能已经随指针结束被浏览器释放。
    }
    return true;
  };

  const handleMove = (event: PointerEvent) => {
    if (finished || event.pointerId !== pointerId) return;
    // 鼠标按键已经松开（常见于在窗口/画布外松手），立即结束手势。
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      latest = event;
      if (teardown()) onEnd(event, moved);
      return;
    }
    if (Math.abs(event.clientX - down.clientX) + Math.abs(event.clientY - down.clientY) > 2) {
      moved = true;
    }
    latest = event;
    if (frame === null) frame = requestAnimationFrame(flush);
  };

  const handleUp = (event: PointerEvent) => {
    if (finished || event.pointerId !== pointerId) return;
    latest = event;
    if (teardown()) onEnd(event, moved);
  };

  const handleCancel = (event: PointerEvent) => {
    if (finished || event.pointerId !== pointerId) return;
    if (teardown()) onEnd(event, moved);
  };

  const handleBlur = () => {
    if (teardown()) onEnd(latest, moved);
  };

  const handleVisibility = () => {
    if (document.hidden && teardown()) onEnd(latest, moved);
  };

  // 让指针在窗口外也能继续收到事件；失败也不影响 window 监听。
  try {
    captureTarget?.setPointerCapture(pointerId);
  } catch {
    // 指针未激活时浏览器会抛错，忽略即可。
  }

  window.addEventListener('pointermove', handleMove, true);
  window.addEventListener('pointerup', handleUp, true);
  window.addEventListener('pointercancel', handleCancel, true);
  window.addEventListener('blur', handleBlur);
  document.addEventListener('visibilitychange', handleVisibility);
}

function startItemDrag(
  event: PointerEvent,
  group: Konva.Group,
  stage: Konva.Stage,
  captureTarget: Element | null,
  rect: DOMRect,
  propsRef: MutableRefObject<KonvaBoardProps>,
): void {
  const start = screenToWorld(event.clientX, event.clientY, stage, rect);
  const originX = group.x();
  const originY = group.y();
  stage.container().style.cursor = 'grabbing';

  listenPointerDrag(
    event,
    (moveEvent) => {
      const point = screenToWorld(moveEvent.clientX, moveEvent.clientY, stage, rect);
      const step =
        propsRef.current.snapEnabled && !moveEvent.altKey ? propsRef.current.gridSize : 1;
      group.position({
        x: snap(originX + point.x - start.x, step),
        y: snap(originY + point.y - start.y, step),
      });
      stage.batchDraw();
    },
    (_endEvent, moved) => {
      stage.container().style.cursor = 'grab';
      if (moved) propsRef.current.onChangeItem(group.id(), { x: group.x(), y: group.y() });
    },
    captureTarget,
  );
}

function startPan(
  event: PointerEvent,
  stage: Konva.Stage,
  captureTarget: Element | null,
  onMoved: () => void,
  onTap: () => void,
): void {
  const originX = stage.x();
  const originY = stage.y();
  const startX = event.clientX;
  const startY = event.clientY;
  stage.container().style.cursor = 'grabbing';

  listenPointerDrag(
    event,
    (moveEvent) => {
      onMoved();
      stage.position({
        x: originX + moveEvent.clientX - startX,
        y: originY + moveEvent.clientY - startY,
      });
    },
    (_endEvent, moved) => {
      stage.container().style.cursor = 'grab';
      if (!moved) onTap();
    },
    captureTarget,
  );
}

function screenToWorld(
  clientX: number,
  clientY: number,
  stage: Konva.Stage,
  rect: DOMRect,
): { x: number; y: number } {
  const scale = stage.scaleX();
  return {
    x: (clientX - rect.left - stage.x()) / scale,
    y: (clientY - rect.top - stage.y()) / scale,
  };
}

function updateNode(node: ItemNode, item: Rect, result: PartitionResult | null): void {
  node.group.position({ x: item.x, y: item.y });
  node.rect.width(item.w);
  node.rect.height(item.h);

  const cell = result?.cells.find((entry) => entry.id === item.id);
  const continuation = cell?.kind === 'continuation';
  const color = !continuation && cell?.row !== undefined ? rowColor(cell.row) : null;
  node.rect.fill(continuation ? '#FEF3C7' : (color?.fill ?? '#E0F2FE'));
  node.rect.stroke(continuation ? '#D97706' : (color?.stroke ?? '#0284C7'));
  node.rect.dash(continuation ? [8, 5] : []);

  const fontSize = Math.max(9, Math.min(18, Math.min(item.w, item.h) * 0.2));
  node.title.width(item.w);
  node.title.fontSize(fontSize);
  node.title.text(displayLabel(item));
  node.title.y(item.h / 2 - fontSize * 1.15);

  node.sub.width(item.w);
  node.sub.fontSize(fontSize * 0.72);
  node.sub.text(
    continuation
      ? `cont · c${cell?.column ?? '?'}`
      : `r${cell?.row ?? '?'} · c${cell?.column ?? '?'}`,
  );
  node.sub.fill(continuation ? '#B45309' : (color?.text ?? '#0369A1'));
  node.sub.y(item.h / 2 + fontSize * 0.25);
}

function syncSelection(
  transformer: Konva.Transformer | null,
  nodes: MutableRefObject<Map<string, ItemNode>>,
  selectedId: string | null,
  overlayLayer: Konva.Layer | null,
): void {
  if (!transformer) return;
  const node = selectedId ? nodes.current.get(selectedId) : null;
  transformer.nodes(node ? [node.rect] : []);
  transformer.forceUpdate();
  overlayLayer?.batchDraw();
}

function drawGridLines(context: any, stage: Konva.Stage, gridSize: number): void {
  const scale = stage.scaleX();
  const left = -stage.x() / scale;
  const top = -stage.y() / scale;
  const right = left + stage.width() / scale;
  const bottom = top + stage.height() / scale;

  let step = Math.max(1, gridSize);
  while ((right - left) / step + (bottom - top) / step > 420) step *= 2;

  const startX = Math.floor(left / step);
  const endX = Math.ceil(right / step);
  const startY = Math.floor(top / step);
  const endY = Math.ceil(bottom / step);

  context.beginPath();
  for (let index = startX; index <= endX; index += 1) {
    if (index % 5 === 0) continue;
    const x = index * step;
    context.moveTo(x, top);
    context.lineTo(x, bottom);
  }
  for (let index = startY; index <= endY; index += 1) {
    if (index % 5 === 0) continue;
    const y = index * step;
    context.moveTo(left, y);
    context.lineTo(right, y);
  }
  context.strokeStyle = '#f1f5f9';
  context.lineWidth = 1 / scale;
  context.stroke();

  context.beginPath();
  for (let index = startX; index <= endX; index += 1) {
    if (index % 5 !== 0) continue;
    const x = index * step;
    context.moveTo(x, top);
    context.lineTo(x, bottom);
  }
  for (let index = startY; index <= endY; index += 1) {
    if (index % 5 !== 0) continue;
    const y = index * step;
    context.moveTo(left, y);
    context.lineTo(right, y);
  }
  context.strokeStyle = '#e2e8f0';
  context.lineWidth = 1 / scale;
  context.stroke();
}

function drawBlocks(
  stage: Konva.Stage,
  layer: Konva.Layer | null,
  blocks: BoardBlock[],
  paddingPx: number,
): void {
  if (!layer) return;
  layer.destroyChildren();
  if (blocks.length === 0) {
    layer.batchDraw();
    return;
  }

  const scale = stage.scaleX();
  const padding = paddingPx / scale;
  const radius = 12 / scale;
  const fontSize = 11 / scale;

  for (const block of blocks) {
    const rect = new Konva.Rect({
      x: block.bounds.x - padding,
      y: block.bounds.y - padding,
      width: block.bounds.w + padding * 2,
      height: block.bounds.h + padding * 2,
      fill: 'rgba(148, 163, 184, 0.07)',
      stroke: 'rgba(100, 116, 139, 0.38)',
      strokeWidth: 1,
      strokeScaleEnabled: false,
      dash: [6, 5],
      cornerRadius: radius,
      listening: false,
    });
    const label = new Konva.Text({
      x: block.bounds.x - padding + 8 / scale,
      y: block.bounds.y - padding + 5 / scale,
      text: `块 ${block.index + 1}`,
      fontSize,
      fontFamily: 'monospace',
      fill: '#94a3b8',
      listening: false,
    });
    layer.add(rect);
    layer.add(label);
  }

  layer.batchDraw();
}

function drawGuides(
  _stage: Konva.Stage,
  layer: Konva.Layer | null,
  _items: Rect[],
  _result: PartitionResult | null,
): void {
  // 参考线太乱，已改为“同一行同色”。保留这个函数只用于清空旧 guide layer。
  if (!layer) return;
  layer.destroyChildren();
  layer.batchDraw();
}

function boundsOf(items: Rect[]): { x: number; y: number; w: number; h: number } {
  const minX = Math.min(...items.map((item) => item.x));
  const maxX = Math.max(...items.map((item) => item.x + item.w));
  const minY = Math.min(...items.map((item) => item.y));
  const maxY = Math.max(...items.map((item) => item.y + item.h));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function rowColor(rowIndex: number): { fill: string; stroke: string; text: string } {
  // 黄金角散列，保证不同行颜色差异稳定且不会每次渲染变化。
  const hue = (rowIndex * 137.508 + 210) % 360;
  return {
    fill: `hsl(${hue} 78% 92%)`,
    stroke: `hsl(${hue} 62% 42%)`,
    text: `hsl(${hue} 58% 30%)`,
  };
}

function displayLabel(item: Rect): string {
  const text = (item.name?.trim() || item.id).replace(/\s+/g, ' ');
  return text.length > 22 ? `${text.slice(0, 22)}…` : text;
}

function snap(value: number, step: number): number {
  return Math.round(value / step) * step;
}
