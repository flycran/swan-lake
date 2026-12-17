import '@mantine/core/styles.css';
import { Button, Group, MantineProvider, SegmentedControl, Text, TextInput } from '@mantine/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { CodeStyleFormat } from '../engine';
import './styles.css';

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

const MIN_SCALE = 0.05;
const MAX_SCALE = 8;

const initialParams = new URLSearchParams(location.search);
const initialImageId = initialParams.get('image_id') ?? '';
const initialFormat: CodeStyleFormat = parseFormat(initialParams.get('format'));

function parseFormat(value: string | null): CodeStyleFormat {
  return value === 'inline' || value === 'tailwind' ? value : 'css';
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || !('tagName' in target)) return false;
  const element = target as HTMLElement;
  if (element.isContentEditable || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT') {
    return true;
  }
  if (element.tagName !== 'INPUT') return false;
  return ![
    'button',
    'checkbox',
    'color',
    'file',
    'hidden',
    'image',
    'radio',
    'range',
    'reset',
    'submit',
  ].includes((element as HTMLInputElement).type);
}

function Pane({
  title,
  viewportRef,
  stageRef,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onWheel,
  view,
  children,
}: {
  title: string;
  viewportRef: (element: HTMLDivElement | null) => void;
  stageRef: (element: HTMLDivElement | null) => void;
  onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (event: React.PointerEvent<HTMLDivElement>) => void;
  onWheel: (event: React.WheelEvent<HTMLDivElement>) => void;
  view: ViewState;
  children: React.ReactNode;
}) {
  return (
    <section className="pane">
      <span className="pane-label">{title}</span>
      <div
        ref={viewportRef}
        className="viewport"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onWheel={onWheel}
      >
        <div
          ref={stageRef}
          className="stage"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
        >
          {children}
        </div>
      </div>
    </section>
  );
}

function App() {
  const [imageId, setImageId] = useState(initialImageId);
  const [preview, setPreview] = useState<CodePreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [view, setView] = useState<ViewState>({ x: 0, y: 0, scale: 1 });
  const [spacePressed, setSpacePressed] = useState(false);
  const [format, setFormat] = useState<CodeStyleFormat>(initialFormat);

  const viewRef = useRef(view);
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const viewportRefs = useRef<Array<HTMLDivElement | null>>([]);
  const stageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const designImageRef = useRef<HTMLImageElement | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const frameCleanupRef = useRef<(() => void) | null>(null);

  const updateView = useCallback((next: ViewState) => {
    viewRef.current = next;
    setView(next);
  }, []);

  const fitView = useCallback(() => {
    if (!preview) return;
    const viewport = viewportRefs.current[0];
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    const scale = Math.min((rect.width - 32) / preview.width, (rect.height - 32) / preview.height);
    const next = {
      scale: Math.min(Math.max(scale, MIN_SCALE), MAX_SCALE),
      x: (rect.width - preview.width * scale) / 2,
      y: (rect.height - preview.height * scale) / 2,
    };
    updateView(next);
  }, [preview, updateView]);

  useEffect(() => {
    if (!preview) return;
    const animation = requestAnimationFrame(() => fitView());
    return () => cancelAnimationFrame(animation);
  }, [preview, fitView]);

  const zoomAt = useCallback(
    (viewport: HTMLDivElement | null, clientX: number, clientY: number, scale: number) => {
      if (!viewport) return;
      const rect = viewport.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const current = viewRef.current;
      const nextScale = Math.min(Math.max(scale, MIN_SCALE), MAX_SCALE);
      updateView({
        x: x - ((x - current.x) * nextScale) / current.scale,
        y: y - ((y - current.y) * nextScale) / current.scale,
        scale: nextScale,
      });
    },
    [updateView],
  );

  const beginDrag = useCallback((pointerX: number, pointerY: number) => {
    dragRef.current = { x: pointerX, y: pointerY };
  }, []);

  const moveDrag = useCallback(
    (pointerX: number, pointerY: number) => {
      const drag = dragRef.current;
      if (!drag) return;
      const current = viewRef.current;
      updateView({
        ...current,
        x: current.x + pointerX - drag.x,
        y: current.y + pointerY - drag.y,
      });
      dragRef.current = { x: pointerX, y: pointerY };
    },
    [updateView],
  );

  const finishDrag = useCallback((pointerId?: number, captureTarget?: Element | null) => {
    if (pointerId !== undefined && captureTarget?.hasPointerCapture(pointerId)) {
      captureTarget.releasePointerCapture(pointerId);
    }
    dragRef.current = null;
    window.getSelection()?.removeAllRanges();
    frameRef.current?.contentWindow?.getSelection()?.removeAllRanges();
  }, []);

  const handleSpaceKeyDown = useCallback((event: KeyboardEvent) => {
    if (event.code !== 'Space' || isEditableTarget(event.target)) return;
    event.preventDefault();
    setSpacePressed(true);
  }, []);

  const handleSpaceKeyUp = useCallback((event: KeyboardEvent) => {
    if (event.code !== 'Space') return;
    if (!isEditableTarget(event.target)) event.preventDefault();
    setSpacePressed(false);
  }, []);

  const resetSpace = useCallback(() => setSpacePressed(false), []);

  useEffect(() => {
    window.addEventListener('keydown', handleSpaceKeyDown);
    window.addEventListener('keyup', handleSpaceKeyUp);
    window.addEventListener('blur', resetSpace);
    return () => {
      window.removeEventListener('keydown', handleSpaceKeyDown);
      window.removeEventListener('keyup', handleSpaceKeyUp);
      window.removeEventListener('blur', resetSpace);
    };
  }, [handleSpaceKeyDown, handleSpaceKeyUp, resetSpace]);

  const startPaneDrag = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      beginDrag(event.clientX, event.clientY);
    },
    [beginDrag],
  );

  const movePaneDrag = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      moveDrag(event.clientX, event.clientY);
    },
    [moveDrag],
  );

  const stopPaneDrag = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      finishDrag(event.pointerId, event.currentTarget);
    },
    [finishDrag],
  );

  const handleWheel = useCallback(
    (event: React.WheelEvent<HTMLDivElement>) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
      zoomAt(event.currentTarget, event.clientX, event.clientY, viewRef.current.scale * factor);
    },
    [zoomAt],
  );

  const handleFrameLoad = useCallback(() => {
    frameCleanupRef.current?.();
    frameCleanupRef.current = null;

    const frame = frameRef.current;
    const frameWindow = frame?.contentWindow;
    if (!frame || !frameWindow || !preview) return;

    const toOuterPoint = (clientX: number, clientY: number) => {
      const rect = frame.getBoundingClientRect();
      return {
        x: rect.left + (clientX / preview.width) * rect.width,
        y: rect.top + (clientY / preview.height) * rect.height,
      };
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const point = toOuterPoint(event.clientX, event.clientY);
      const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
      zoomAt(viewportRefs.current[1], point.x, point.y, viewRef.current.scale * factor);
    };

    frameWindow.addEventListener('keydown', handleSpaceKeyDown);
    frameWindow.addEventListener('keyup', handleSpaceKeyUp);
    frameWindow.addEventListener('wheel', onWheel, { passive: false });

    frameCleanupRef.current = () => {
      frameWindow.removeEventListener('keydown', handleSpaceKeyDown);
      frameWindow.removeEventListener('keyup', handleSpaceKeyUp);
      frameWindow.removeEventListener('wheel', onWheel);
    };
  }, [preview, zoomAt, handleSpaceKeyDown, handleSpaceKeyUp, resetSpace]);

  useEffect(() => () => frameCleanupRef.current?.(), []);

  const load = useCallback(async (id: string) => {
    const normalizedId = id.trim();
    if (!normalizedId) return;

    const url = new URL(location.href);
    if (url.searchParams.get('image_id') !== normalizedId) {
      url.searchParams.set('image_id', normalizedId);
      history.replaceState(null, '', url);
    }

    setLoading(true);
    setError('');
    setPreview(null);
    try {
      const response = await fetch(`/api/code?image_id=${encodeURIComponent(normalizedId)}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? response.statusText);
      setPreview(body as CodePreview);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  const changeFormat = useCallback((next: CodeStyleFormat) => {
    setFormat(next);
    const url = new URL(location.href);
    if (next === 'css') url.searchParams.delete('format');
    else url.searchParams.set('format', next);
    history.replaceState(null, '', url);
  }, []);

  useEffect(() => {
    if (initialImageId) void load(initialImageId);
  }, [load]);

  return (
    <>
      <Group component="header" className="toolbar" gap="sm" wrap="nowrap">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const id = imageId.trim();
            if (id) {
              void load(id);
              event.currentTarget.querySelector('input')?.blur();
            }
          }}
        >
          <TextInput
            className="image-input"
            size="sm"
            value={imageId}
            onChange={(event) => setImageId(event.currentTarget.value)}
            placeholder="image id"
            aria-label="image id"
            autoComplete="off"
            spellCheck={false}
            required
          />
        </form>
        <Button size="sm" loading={loading} onClick={() => void load(imageId.trim())}>
          生成
        </Button>
        <Button size="sm" variant="default" disabled={loading || !preview} onClick={fitView}>
          适配
        </Button>
        <SegmentedControl
          size="sm"
          value={format}
          onChange={(value) => changeFormat(parseFormat(value))}
          data={[
            { label: 'CSS', value: 'css' },
            { label: '内联', value: 'inline' },
            { label: 'Tailwind', value: 'tailwind' },
          ]}
          aria-label="样式输出格式"
        />
        <Text size="sm" c="dimmed" ff="monospace" className="zoom">
          {Math.round(view.scale * 100)}%
        </Text>
        <Text size="sm" c={error ? 'red' : 'dimmed'} className="status" title={error || undefined}>
          {loading
            ? '生成中...'
            : error ||
              `${preview ? `${preview.width} × ${preview.height}` : '输入 image id 后加载'}`}
        </Text>
      </Group>

      <main>
        <Pane
          title="设计图"
          viewportRef={(element) => {
            viewportRefs.current[0] = element;
          }}
          stageRef={(element) => {
            stageRefs.current[0] = element;
          }}
          onPointerDown={startPaneDrag}
          onPointerMove={movePaneDrag}
          onPointerUp={stopPaneDrag}
          onPointerCancel={stopPaneDrag}
          onWheel={handleWheel}
          view={view}
        >
          {preview?.imageUrl ? (
            <img
              ref={designImageRef}
              src={`/api/image?url=${encodeURIComponent(preview.imageUrl)}`}
              width={preview.width}
              height={preview.height}
              alt=""
              draggable={false}
            />
          ) : (
            <div className="placeholder">没有设计图底图</div>
          )}
        </Pane>

        <Pane
          title="Code 渲染"
          viewportRef={(element) => {
            viewportRefs.current[1] = element;
          }}
          stageRef={(element) => {
            stageRefs.current[1] = element;
          }}
          onPointerDown={startPaneDrag}
          onPointerMove={movePaneDrag}
          onPointerUp={stopPaneDrag}
          onPointerCancel={stopPaneDrag}
          onWheel={handleWheel}
          view={view}
        >
          {preview ? (
            <>
              <iframe
                ref={frameRef}
                src={`/artboard?image_id=${encodeURIComponent(imageId.trim())}&format=${format}`}
                width={preview.width}
                height={preview.height}
                title="codegen preview"
                scrolling="no"
                sandbox="allow-same-origin"
                onLoad={handleFrameLoad}
              />
              {spacePressed && <div className="drag-cover" />}
            </>
          ) : (
            <div className="placeholder">输入 image id 后生成</div>
          )}
        </Pane>
      </main>
    </>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('缺少 #root');

createRoot(root).render(
  <MantineProvider defaultColorScheme="light" theme={{ primaryColor: 'blue', defaultRadius: 'md' }}>
    <App />
  </MantineProvider>,
);
