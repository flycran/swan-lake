/**
 * 来自 Konva 官方示例：
 * https://konvajs.org/docs/sandbox/Objects_Snapping.html
 *
 * 本平台使用 Konva 的 dragBoundFunc 做吸附：Konva 在写入拖拽位置前就会拿到
 * 吸附后的绝对坐标，避免“先跟鼠标、dragmove 再吸附”的两帧闪烁。
 * 吸附目标使用 stage（设计稿）坐标；判定距离按缩放换算成屏幕像素。
 */
import Konva from 'konva';

const GUIDELINE_OFFSET = 5;

interface SnapBound {
  guide: number;
  offset: number;
  snap: 'start';
}

interface Guide {
  lineGuide: number;
  offset: number;
  orientation: 'V' | 'H';
  snap: SnapBound['snap'];
}

interface SnapRanges {
  /** 竖直辅助线对应的 x 轴判定距离，已换算成 stage 坐标。 */
  vertical: number;
  /** 水平辅助线对应的 y 轴判定距离，已换算成 stage 坐标。 */
  horizontal: number;
}

interface DragSnapResult {
  /** Konva dragBoundFunc 需要返回的画布绝对坐标。 */
  canvasPosition: { x: number; y: number };
  guides: Guide[];
}

function getSnapRanges(stage: Konva.Stage): SnapRanges {
  return {
    vertical: GUIDELINE_OFFSET / Math.abs(stage.scaleX()),
    horizontal: GUIDELINE_OFFSET / Math.abs(stage.scaleY()),
  };
}

function getGuideStops(stage: Konva.Stage, skipShape: Konva.Node) {
  // 这个平台只做左边界和上边界吸附，不做中心/右边界/下边界。
  const vertical: number[] = [];
  const horizontal: number[] = [];

  stage.find('.object').forEach((guideItem) => {
    if (guideItem === skipShape) {
      return;
    }

    const box = guideItem.getClientRect({ relativeTo: stage });
    vertical.push(box.x);
    horizontal.push(box.y);
  });

  return { vertical, horizontal };
}

function snapDragPosition(
  stage: Konva.Stage,
  target: Konva.Node,
  canvasPosition: { x: number; y: number },
): DragSnapResult {
  const stageToCanvas = stage.getAbsoluteTransform();
  const canvasToStage = stageToCanvas.copy().invert();

  // dragBoundFunc 收到画布绝对坐标；先换算成 stage（设计稿）坐标。
  const proposedStagePosition = canvasToStage.point(canvasPosition);
  const currentStagePosition = target.getAbsolutePosition(stage);
  const currentBox = target.getClientRect({ relativeTo: stage });
  const proposedBox = {
    x: currentBox.x + proposedStagePosition.x - currentStagePosition.x,
    y: currentBox.y + proposedStagePosition.y - currentStagePosition.y,
  };

  const ranges = getSnapRanges(stage);
  const guides: Guide[] = [];
  let stagePosition = proposedStagePosition;

  // 只吸附左边界和上边界；同一个方向选择距离最近的目标。
  const stops = getGuideStops(stage, target);
  let bestX: { guide: number; diff: number } | undefined;
  for (const guide of stops.vertical) {
    const diff = Math.abs(guide - proposedBox.x);
    if (diff < ranges.vertical && (!bestX || diff < bestX.diff)) {
      bestX = { guide, diff };
    }
  }
  if (bestX) {
    stagePosition.x += bestX.guide - proposedBox.x;
    guides.push({ lineGuide: bestX.guide, offset: 0, orientation: 'V', snap: 'start' });
  }

  let bestY: { guide: number; diff: number } | undefined;
  for (const guide of stops.horizontal) {
    const diff = Math.abs(guide - proposedBox.y);
    if (diff < ranges.horizontal && (!bestY || diff < bestY.diff)) {
      bestY = { guide, diff };
    }
  }
  if (bestY) {
    stagePosition.y += bestY.guide - proposedBox.y;
    guides.push({ lineGuide: bestY.guide, offset: 0, orientation: 'H', snap: 'start' });
  }

  return { canvasPosition: stageToCanvas.point(stagePosition), guides };
}

function drawGuides(guides: Guide[], layer: Konva.Layer): void {
  const stage = layer.getStage();
  if (!stage) return;

  const scale = stage.scaleX();
  const range = 6000 / scale;

  guides.forEach((guide) => {
    const line =
      guide.orientation === 'H'
        ? new Konva.Line({
            points: [-range, 0, range, 0],
            stroke: 'rgb(0, 161, 255)',
            strokeWidth: 1,
            strokeScaleEnabled: false,
            name: 'guid-line',
            dash: [4 / scale, 6 / scale],
          })
        : new Konva.Line({
            points: [0, -range, 0, range],
            stroke: 'rgb(0, 161, 255)',
            strokeWidth: 1,
            strokeScaleEnabled: false,
            name: 'guid-line',
            dash: [4 / scale, 6 / scale],
          });

    layer.add(line);
    // guideLayer 位于 stage 下且自身无变换；辅助线用设计稿坐标。
    line.position(
      guide.orientation === 'H' ? { x: 0, y: guide.lineGuide } : { x: guide.lineGuide, y: 0 },
    );
  });
}

function clearGuidelines(layer: Konva.Layer | null): void {
  layer?.find('.guid-line').forEach((line) => line.destroy());
}

/** 官方 dragBoundFunc 事件接入；只处理标记为 object 的节点。 */
export function attachAlignmentGuides(stage: Konva.Stage, guideLayer: Konva.Layer): void {
  stage.on('dragstart', (event) => {
    const target = event.target;
    if (target.name() !== 'object') return;

    // Konva 会在写位置前调用 dragBoundFunc，因此这里返回的坐标不会产生闪烁。
    target.dragBoundFunc((canvasPosition) => {
      const result = snapDragPosition(stage, target, canvasPosition);
      clearGuidelines(guideLayer);
      if (result.guides.length > 0) {
        drawGuides(result.guides, guideLayer);
      }
      return result.canvasPosition;
    });
  });

  stage.on('dragend', () => {
    clearGuidelines(guideLayer);
  });
}
