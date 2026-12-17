import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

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

const initialImageId = new URLSearchParams(location.search).get('image_id') ?? '';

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
  const [dragging, setDragging] = useState(false);

  const viewRef = useRef(view);
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const viewportRefs = useRef<Array<HTMLDivElement | null>>([]);
  const stageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const designImageRef = useRef<HTMLImageElement | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);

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
    (clientX: number, clientY: number, scale: number) => {
      const viewport = viewportRefs.current[0];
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

  const startDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    dragRef.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }, []);

  const moveDrag = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag) return;
      const current = viewRef.current;
      updateView({
        ...current,
        x: current.x + event.clientX - drag.x,
        y: current.y + event.clientY - drag.y,
      });
      dragRef.current = { x: event.clientX, y: event.clientY };
    },
    [updateView],
  );

  const stopDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setDragging(false);
  }, []);

  const handleWheel = useCallback(
    (event: React.WheelEvent<HTMLDivElement>) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
      zoomAt(event.clientX, event.clientY, viewRef.current.scale * factor);
    },
    [zoomAt],
  );

  const load = useCallback(async (id: string) => {
    setLoading(true);
    setError('');
    setPreview(null);
    try {
      const response = await fetch(`/api/code?image_id=${encodeURIComponent(id)}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? response.statusText);
      setPreview(body as CodePreview);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialImageId) void load(initialImageId);
  }, [load]);

  return (
    <>
      <header>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const id = imageId.trim();
            if (id) void load(id);
          }}
        >
          <input
            value={imageId}
            onChange={(event) => setImageId(event.target.value)}
            placeholder="image id"
            autoComplete="off"
            spellCheck={false}
            required
          />
        </form>
        <button disabled={loading} onClick={() => void load(imageId.trim())}>
          生成
        </button>
        <button className="secondary" disabled={loading || !preview} onClick={fitView}>
          适配
        </button>
        <span className="zoom">{Math.round(view.scale * 100)}%</span>
        <span className={`status${error ? ' error' : ''}`}>
          {loading
            ? '生成中...'
            : error ||
              `${preview ? `${preview.width} × ${preview.height}` : '输入 image id 后加载'}`}
        </span>
      </header>

      <main>
        <Pane
          title="设计图"
          viewportRef={(element) => {
            viewportRefs.current[0] = element;
          }}
          stageRef={(element) => {
            stageRefs.current[0] = element;
          }}
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={stopDrag}
          onPointerCancel={stopDrag}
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
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={stopDrag}
          onPointerCancel={stopDrag}
          onWheel={handleWheel}
          view={view}
        >
          {preview ? (
            <>
              <iframe
                ref={frameRef}
                src={`/artboard?image_id=${encodeURIComponent(imageId.trim())}`}
                width={preview.width}
                height={preview.height}
                title="codegen preview"
                scrolling="no"
                sandbox="allow-same-origin"
              />
              <div className="drag-cover" onPointerDown={startDrag} />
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

createRoot(root).render(<App />);
