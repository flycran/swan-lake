/**
 * Codegen 预览客户端：左侧设计底图，右侧生成代码 iframe。
 * 两个 stage 共享同一组 translate/scale，因此拖动和缩放始终同步。
 */
const form = document.getElementById('form') as HTMLFormElement;
const input = document.getElementById('image-id') as HTMLInputElement;
const loadButton = document.getElementById('load') as HTMLButtonElement;
const fitButton = document.getElementById('fit') as HTMLButtonElement;
const status = document.getElementById('status') as HTMLElement;
const empty = document.getElementById('empty') as HTMLElement;
const designImage = document.getElementById('design-image') as HTMLImageElement;
const frame = document.getElementById('frame') as HTMLIFrameElement;

const panes = [
  document.getElementById('design-pane') as HTMLElement,
  document.getElementById('code-pane') as HTMLElement,
];
const viewports = [
  document.getElementById('design-viewport') as HTMLElement,
  document.getElementById('code-viewport') as HTMLElement,
];
const stages = [
  document.getElementById('design-stage') as HTMLElement,
  document.getElementById('code-stage') as HTMLElement,
];

interface CodePreview {
  width: number;
  height: number;
  imageUrl?: string;
}

interface ViewState {
  x: number;
  y: number;
  scale: number;
}

const view: ViewState = { x: 0, y: 0, scale: 1 };
let boardWidth = 0;
let boardHeight = 0;
let drag: { x: number; y: number } | null = null;
let loaded = false;

function applyView(): void {
  const transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  for (const stage of stages) stage.style.transform = transform;
  const zoom = document.getElementById('zoom');
  if (zoom) zoom.textContent = `${Math.round(view.scale * 100)}%`;
}

function fitView(): void {
  if (!boardWidth || !boardHeight) return;
  const rect = viewports[0]!.getBoundingClientRect();
  const padding = 32;
  view.scale = Math.min(
    Math.max((rect.width - padding) / boardWidth, 0.05),
    Math.max((rect.height - padding) / boardHeight, 0.05),
  );
  view.x = (rect.width - boardWidth * view.scale) / 2;
  view.y = (rect.height - boardHeight * view.scale) / 2;
  applyView();
}

function zoomAt(clientX: number, clientY: number, nextScale: number): void {
  const rect = viewports[0]!.getBoundingClientRect();
  const localX = clientX - rect.left;
  const localY = clientY - rect.top;
  const scale = Math.min(Math.max(nextScale, 0.05), 8);
  view.x = localX - ((localX - view.x) * scale) / view.scale;
  view.y = localY - ((localY - view.y) * scale) / view.scale;
  view.scale = scale;
  applyView();
}

function setLoading(loading: boolean): void {
  loadButton.disabled = loading;
  fitButton.disabled = loading;
  input.disabled = loading;
  status.classList.toggle('error', false);
  if (loading) status.textContent = '生成中...';
}

function setError(message: string): void {
  status.textContent = message;
  status.classList.add('error');
}

async function loadPreview(imageId: string): Promise<void> {
  setLoading(true);
  empty.hidden = true;
  designImage.hidden = true;
  frame.hidden = true;
  try {
    const response = await fetch(`/api/code?image_id=${encodeURIComponent(imageId)}`);
    const body = await response.json();
    if (!response.ok) throw new Error(body.message ?? response.statusText);

    const preview = body as CodePreview;
    if (!Number.isFinite(preview.width) || !Number.isFinite(preview.height)) {
      throw new Error('metadata 缺少画板尺寸');
    }

    boardWidth = preview.width;
    boardHeight = preview.height;
    designImage.width = boardWidth;
    designImage.height = boardHeight;
    designImage.src = preview.imageUrl
      ? `/api/image?url=${encodeURIComponent(preview.imageUrl)}`
      : '';
    designImage.hidden = !preview.imageUrl;
    frame.width = String(boardWidth);
    frame.height = String(boardHeight);
    frame.style.width = `${boardWidth}px`;
    frame.style.height = `${boardHeight}px`;
    frame.src = `/artboard?image_id=${encodeURIComponent(imageId)}`;
    designImage.hidden = false;
    frame.hidden = false;
    loaded = true;
    fitView();
    status.textContent = `${boardWidth} × ${boardHeight}`;
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  } finally {
    setLoading(false);
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const imageId = input.value.trim();
  if (imageId) void loadPreview(imageId);
});
loadButton.addEventListener('click', () => {
  const imageId = input.value.trim();
  if (imageId) void loadPreview(imageId);
});
fitButton.addEventListener('click', () => {
  if (loaded) fitView();
});

for (const viewport of viewports) {
  viewport.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    drag = { x: event.clientX, y: event.clientY };
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('dragging');
  });

  viewport.addEventListener('pointermove', (event) => {
    if (!drag) return;
    view.x += event.clientX - drag.x;
    view.y += event.clientY - drag.y;
    drag = { x: event.clientX, y: event.clientY };
    applyView();
  });

  const stopDrag = (event: PointerEvent) => {
    if (viewport.hasPointerCapture(event.pointerId)) {
      viewport.releasePointerCapture(event.pointerId);
    }
    drag = null;
    viewport.classList.remove('dragging');
  };
  viewport.addEventListener('pointerup', stopDrag);
  viewport.addEventListener('pointercancel', stopDrag);

  viewport.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
      zoomAt(event.clientX, event.clientY, view.scale * factor);
    },
    { passive: false },
  );
}

{
  const zoom = document.getElementById('zoom');
  if (zoom) zoom.textContent = '100%';
}
window.addEventListener('resize', () => {
  if (loaded) fitView();
});
