/**
 * 预览客户端：从 Bun 后端获取已渲染的预览数据，只负责挂载 DOM 与画布交互
 * （缩放/平移/选中标注/样式面板）。
 */
import type { PreviewPayload } from './model';
import { mountPanel } from './panel';
import { mountUpdateStatus } from './update-status';
import { mountViewer } from './viewer';

void mountUpdateStatus(document.getElementById('update-status')!);

async function mountPreview(): Promise<void> {
  const response = await fetch('/api/preview');
  if (!response.ok) throw new Error(`预览数据加载失败：HTTP ${response.status}`);
  const payload = (await response.json()) as PreviewPayload;

  const preview = document.getElementById('preview')!;
  preview.innerHTML = payload.html;
  mountViewer({
    canvas: document.getElementById('canvas')!,
    stage: document.getElementById('stage')!,
    overlay: document.getElementById('overlay')!,
    zoomLabel: document.getElementById('zoom')!,
    artboardWidth: payload.width,
    artboardHeight: payload.height,
    nodes: new Map(payload.nodes.map((node) => [node.id, node] as const)),
    onSelectionChange: mountPanel(document.getElementById('panel')!),
  });
}

void mountPreview().catch((error) => {
  document.getElementById('preview')!.textContent =
    error instanceof Error ? error.message : String(error);
});
