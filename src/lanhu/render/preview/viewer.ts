/**
 * 画布视图交互：缩放、平移、hover 高亮、点击选中标注、选中与悬浮元素的距离标注。
 *
 * 默认把整块画板缩放到刚好完整显示并居中。滚轮以光标为锚点缩放，按住左键拖拽
 * 平移（位移超过阈值即视为拖拽，否则按点击处理）。
 *
 * 选中框、尺寸标签、悬浮框与距离线都画在 overlay 上：overlay 覆盖 canvas 视口且
 * 不参与 stage 变换，故坐标由设计稿坐标换算 `屏幕 = stage 偏移 + 设计稿坐标 × 缩放`
 * 得到，随缩放/平移显式重算。尺寸与距离均取设计稿逻辑像素。
 *
 * 距离标注分两种关系：
 * - 互相包含：显示四条边的内距离（包含者边到被包含者边的间距）；
 * - 无包含关系：按水平/垂直方向各自存在间隔时才显示该方向的距离。
 *
 * 返回卸载函数，用于移除挂载期间注册在画布和窗口上的监听。
 */
import type { PreviewNode } from './model';

interface ViewerOptions {
  canvas: HTMLElement;
  stage: HTMLElement;
  overlay: HTMLElement;
  zoomLabel: HTMLElement;
  artboardWidth: number;
  artboardHeight: number;
  nodes: Map<string, PreviewNode>;
  /** 选中节点变化回调（含取消选中传 null） */
  onSelectionChange?: (node: PreviewNode | null) => void;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 2.3;
/** 拖拽判定阈值（px）：小于该位移视为点击 */
const DRAG_THRESHOLD = 3;

const isBox = (node: PreviewNode | undefined): node is PreviewNode =>
  node?.width !== undefined && node?.height !== undefined;

const boxOf = (node: PreviewNode): Box => {
  const left = node.left ?? 0;
  const top = node.top ?? 0;
  return { left, top, right: left + (node.width ?? 0), bottom: top + (node.height ?? 0) };
};

/** outer 是否完全包含 inner */
const encloses = (outer: Box, inner: Box): boolean =>
  inner.left >= outer.left &&
  inner.top >= outer.top &&
  inner.right <= outer.right &&
  inner.bottom <= outer.bottom;

export function mountViewer(options: ViewerOptions): () => void {
  const { canvas, stage, overlay, zoomLabel, artboardWidth, artboardHeight, nodes } = options;
  const hoverBox = overlay.querySelector<HTMLElement>('.hover-box')!;

  /** stage 变换：translate 后 scale，原点固定在左上角 */
  let scale = 1;
  let tx = 0;
  let ty = 0;
  let selected: Element | null = null;
  let hovered: Element | null = null;

  /** 设置选中并通知外部（面板等），统一走这里以保证回调不漏 */
  const setSelected = (el: Element | null): void => {
    selected = el;
    const lid = el?.getAttribute('data-lid');
    options.onSelectionChange?.(lid ? (nodes.get(lid) ?? null) : null);
  };

  const applyTransform = (): void => {
    stage.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  };

  /** 默认视图：整块画板刚好完整显示并居中，缩放钳制在缩放范围内 */
  const fit = (): void => {
    const vw = canvas.clientWidth;
    const vh = canvas.clientHeight;
    const fitted = Math.min(vw / artboardWidth, vh / artboardHeight);
    scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, fitted));
    tx = (vw - artboardWidth * scale) / 2;
    ty = (vh - artboardHeight * scale) / 2;
    applyTransform();
    updateAnnotations();
  };

  /** 设计稿坐标 → overlay 视口坐标 */
  const toViewport = (x: number, y: number): { x: number; y: number } => ({
    x: tx + x * scale,
    y: ty + y * scale,
  });

  /** 元素 → 视口内矩形（相对 canvas 左上角） */
  const rectInViewport = (el: Element): DOMRect => {
    const r = el.getBoundingClientRect();
    const c = canvas.getBoundingClientRect();
    return new DOMRect(r.left - c.left, r.top - c.top, r.width, r.height);
  };

  const setPos = (el: HTMLElement, left: number, top: number): void => {
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  };

  const makeTag = (text: string, centerX: number, centerY: number): HTMLElement => {
    const tag = document.createElement('div');
    tag.className = 'sel-tag';
    tag.textContent = text;
    tag.style.transform = 'translate(-50%, -50%)';
    setPos(tag, centerX, centerY);
    return tag;
  };

  const updateSelectionBox = (): void => {
    if (!selected) return;
    const rect = rectInViewport(selected);
    const box = document.createElement('div');
    box.className = 'sel-box';
    box.style.width = `${rect.width}px`;
    box.style.height = `${rect.height}px`;
    setPos(box, rect.left, rect.top);
    overlay.append(box);
  };

  /** 选中元素的尺寸标签；与距离标注互斥，避免两者互相遮挡 */
  const updateSizeTags = (): void => {
    if (!selected) return;
    const rect = rectInViewport(selected);
    const node = nodes.get(selected.getAttribute('data-lid') ?? '');
    if (!node) return;
    const wTag = makeTag(`${node.width ?? 0}px`, rect.left + rect.width / 2, rect.top - 12);
    const hTag = makeTag(
      `${node.height ?? 0}px`,
      rect.left + rect.width + 22,
      rect.top + rect.height / 2,
    );
    overlay.append(wTag, hTag);
  };

  /** 距离线：水平线画在 y，垂直线画在 x；gap 为设计稿像素值 */
  const addDistance = (
    side: 'h' | 'v',
    from: number,
    to: number,
    at: number,
    gap: number,
  ): void => {
    const line = document.createElement('div');
    line.className = 'dist-line';
    if (side === 'h') {
      const p1 = toViewport(from, at);
      const p2 = toViewport(to, at);
      line.style.height = '1px';
      line.style.width = `${Math.abs(p2.x - p1.x)}px`;
      setPos(line, Math.min(p1.x, p2.x), p1.y);
    } else {
      const p1 = toViewport(at, from);
      const p2 = toViewport(at, to);
      line.style.width = '1px';
      line.style.height = `${Math.abs(p2.y - p1.y)}px`;
      setPos(line, p1.x, Math.min(p1.y, p2.y));
    }
    overlay.append(line);
    const mid = (from + to) / 2;
    const p = side === 'h' ? toViewport(mid, at) : toViewport(at, mid);
    const tag = makeTag(`${Math.round(gap)}px`, p.x, p.y);
    tag.classList.add('dist-tag');
    overlay.append(tag);
  };

  /**
   * 连接虚线：距离线的远端未触及悬浮元素时补一条蓝色虚线接过去。
   * side 为虚线自身方向：'h' 水平虚线（from/to 是 x、at 是 y），'v' 垂直虚线（from/to 是 y、at 是 x）。
   */
  const addConnector = (side: 'h' | 'v', from: number, to: number, at: number): void => {
    const line = document.createElement('div');
    line.className = 'dist-connector';
    if (side === 'h') {
      const p1 = toViewport(from, at);
      const p2 = toViewport(to, at);
      line.style.borderTop = '1px dashed #2f80ed';
      line.style.height = '0';
      line.style.width = `${Math.abs(p2.x - p1.x)}px`;
      setPos(line, Math.min(p1.x, p2.x), p1.y);
    } else {
      const p1 = toViewport(at, from);
      const p2 = toViewport(at, to);
      line.style.borderLeft = '1px dashed #2f80ed';
      line.style.width = '0';
      line.style.height = `${Math.abs(p2.y - p1.y)}px`;
      setPos(line, p1.x, Math.min(p1.y, p2.y));
    }
    overlay.append(line);
  };

  /** 互相包含：四条边的内距离 */
  const renderInnerDistances = (outer: Box, inner: Box): void => {
    const midY = (inner.top + inner.bottom) / 2;
    const midX = (inner.left + inner.right) / 2;
    if (inner.left > outer.left)
      addDistance('h', outer.left, inner.left, midY, inner.left - outer.left);
    if (inner.top > outer.top) addDistance('v', outer.top, inner.top, midX, inner.top - outer.top);
    if (inner.right < outer.right) {
      addDistance('h', inner.right, outer.right, midY, outer.right - inner.right);
    }
    if (inner.bottom < outer.bottom) {
      addDistance('v', inner.bottom, outer.bottom, midX, outer.bottom - inner.bottom);
    }
  };

  /** 无包含关系：水平/垂直各自有间隔才显示 */
  const renderOuterDistances = (a: Box, b: Box): void => {
    // 水平间隔
    const bRightOfA = a.right <= b.left;
    const bLeftOfA = b.right <= a.left;
    if (bRightOfA || bLeftOfA) {
      const aEdge = bRightOfA ? a.right : a.left; // 选中元素朝向悬浮元素的边
      const bEdge = bRightOfA ? b.left : b.right; // 悬浮元素朝向选中元素的边
      const overlapTop = Math.max(a.top, b.top);
      const overlapBottom = Math.min(a.bottom, b.bottom);
      const y =
        overlapTop < overlapBottom ? (overlapTop + overlapBottom) / 2 : (a.top + a.bottom) / 2;
      addDistance('h', aEdge, bEdge, y, Math.abs(bEdge - aEdge));
      // 连接虚线始终从悬浮元素的边出发；该点落在其垂直范围外时补线，避免悬空
      if (y < b.top || y > b.bottom) addConnector('v', y, y < b.top ? b.top : b.bottom, bEdge);
    }
    // 垂直间隔
    const bBelowA = a.bottom <= b.top;
    const bAboveA = b.bottom <= a.top;
    if (bBelowA || bAboveA) {
      const aEdge = bBelowA ? a.bottom : a.top;
      const bEdge = bBelowA ? b.top : b.bottom;
      const overlapLeft = Math.max(a.left, b.left);
      const overlapRight = Math.min(a.right, b.right);
      const x =
        overlapLeft < overlapRight ? (overlapLeft + overlapRight) / 2 : (a.left + a.right) / 2;
      addDistance('v', aEdge, bEdge, x, Math.abs(bEdge - aEdge));
      if (x < b.left || x > b.right) addConnector('h', x, x < b.left ? b.left : b.right, bEdge);
    }
  };

  const renderDistances = (selectedEl: Element, hoverEl: Element): void => {
    const a = nodes.get(selectedEl.getAttribute('data-lid') ?? '');
    const b = nodes.get(hoverEl.getAttribute('data-lid') ?? '');
    if (!isBox(a) || !isBox(b)) return;
    const boxA = boxOf(a);
    const boxB = boxOf(b);
    if (encloses(boxA, boxB)) renderInnerDistances(boxA, boxB);
    else if (encloses(boxB, boxA)) renderInnerDistances(boxB, boxA);
    else renderOuterDistances(boxA, boxB);
  };

  /**
   * 统一重绘标注：选中框、尺寸标签、hover 框、距离线。
   * 距离标注与尺寸标签互斥——存在距离关系时只显示距离，避免标注互相遮挡。
   */
  const updateAnnotations = (): void => {
    for (const el of overlay.querySelectorAll(
      '.sel-box, .sel-tag, .dist-line, .dist-tag, .dist-connector',
    )) {
      el.remove();
    }

    const measuring = selected !== null && hovered !== null && hovered !== selected;
    updateSelectionBox();
    if (measuring) {
      renderDistances(selected!, hovered!);
    } else {
      updateSizeTags();
    }

    if (!hovered || hovered === selected) {
      hoverBox.style.display = 'none';
      return;
    }
    const rect = rectInViewport(hovered);
    hoverBox.style.display = 'block';
    hoverBox.classList.toggle('against-selection', selected !== null);
    hoverBox.style.width = `${rect.width}px`;
    hoverBox.style.height = `${rect.height}px`;
    setPos(hoverBox, rect.left, rect.top);
  };

  /** 命中层元素：虚拟 DOM 里带 data-lid 的节点 */
  const hitTest = (target: Element | null): Element | null => target?.closest('[data-lid]') ?? null;

  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const c = canvas.getBoundingClientRect();
    const mx = event.clientX - c.left;
    const my = event.clientY - c.top;
    const next = Math.min(
      MAX_SCALE,
      Math.max(MIN_SCALE, scale * (event.deltaY < 0 ? 1.1 : 1 / 1.1)),
    );
    // 以光标为锚点：光标下的设计稿坐标在缩放前后保持不变
    const k = next / scale;
    tx = mx - (mx - tx) * k;
    ty = my - (my - ty) * k;
    scale = next;
    applyTransform();
    updateAnnotations();
  };

  let pointerDown = false;
  let dragged = false;
  let startX = 0;
  let startY = 0;
  let startTx = 0;
  let startTy = 0;

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    pointerDown = true;
    dragged = false;
    startX = event.clientX;
    startY = event.clientY;
    startTx = tx;
    startTy = ty;
    canvas.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (pointerDown) {
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (!dragged && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        dragged = true;
        canvas.classList.add('dragging');
      }
      if (dragged) {
        tx = startTx + dx;
        ty = startTy + dy;
        applyTransform();
        // 平移中指针下的元素持续变化，高亮与距离无意义，隐藏后统一重绘标注
        hovered = null;
        updateAnnotations();
      }
      return;
    }
    // 光标形态：仅画板外空白区显示抓手，平移本身不受位置限制
    const onBoard = !!(event.target as Element | null)?.closest?.('[data-dev-preview]');
    canvas.classList.toggle('can-pan', !onBoard);
    hovered = hitTest(event.target as Element | null);
    updateAnnotations();
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (!pointerDown) return;
    pointerDown = false;
    canvas.classList.remove('dragging');
    if (dragged) {
      // 拖拽结束按释放点重新命中，恢复 hover 高亮
      hovered = hitTest(document.elementFromPoint(event.clientX, event.clientY));
      updateAnnotations();
      return;
    }
    // 未拖拽即点击：按释放点命中（指针捕获下 e.target 恒为 canvas）
    const hit = hitTest(document.elementFromPoint(event.clientX, event.clientY));
    setSelected(hit === selected ? null : hit);
    updateAnnotations();
  };

  const onPointerLeave = (): void => {
    hovered = null;
    canvas.classList.remove('can-pan');
    updateAnnotations();
  };

  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointerleave', onPointerLeave);
  window.addEventListener('resize', fit);
  fit();

  return () => {
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    window.removeEventListener('resize', fit);
  };
}
