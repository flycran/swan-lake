/**
 * 预览客户端：在浏览器端跑完整管线（mock → 归一化 → 层树 → 虚拟 DOM → 片段渲染），
 * 注入 index.html 的 #preview，并挂载画布视图交互（缩放/平移/选中标注）。
 * 整条管线都在 client 的 import 图谱里，任何依赖模块（转换器/树/虚拟 DOM/渲染/
 * mock/交互）变化都由 bun dev server 自动 reload。
 */

import coverUrl from '../../../../mocks/FigmaCover.png';
import figmaJson from '../../../../mocks/figma_json.json';
import { convertDesignSource } from '../../design/convert';
import { buildLayerTree, type SketchLayerNode } from '../../design/tree';
import { buildVirtualDOM, type LanhuElement } from '../vdom';
import { mountPanel } from './panel';
import { renderPreviewContainer } from './render';
import { mountUpdateStatus } from './update-status';
import { mountViewer } from './viewer';

void mountUpdateStatus(document.getElementById('update-status')!);

const tree = buildLayerTree(convertDesignSource(figmaJson, 'd2c-figma'));
const root = buildVirtualDOM(tree).artboardElement;

/** 层节点索引：选中标注按 lid 取设计稿尺寸 */
const nodes = new Map<string, SketchLayerNode>();
const collect = (node: SketchLayerNode): void => {
  if (node.id !== undefined) nodes.set(node.id, node);
  for (const child of node.children) collect(child);
};
collect(tree);

const preview = document.getElementById('preview')!;
preview.innerHTML = renderPreviewContainer(root, coverUrl);

const info = (root as LanhuElement).info;
mountViewer({
  canvas: document.getElementById('canvas')!,
  stage: document.getElementById('stage')!,
  overlay: document.getElementById('overlay')!,
  zoomLabel: document.getElementById('zoom')!,
  artboardWidth: info?.width ?? 0,
  artboardHeight: info?.height ?? 0,
  nodes,
  onSelectionChange: mountPanel(document.getElementById('panel')!),
});
