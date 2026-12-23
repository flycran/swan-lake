/**
 * 渲染预览客户端：选择设计图后从后端获取占位 HTML 与节点数据，挂载画布交互。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { mountApp } from '../../preview/mount';
import { TargetSelector } from '../../preview/TargetSelector';
import type { Target } from '../../preview/types';
import { useQueryParam } from '../../preview/useQueryParam';
import type { PreviewPayload } from './model';
import { mountPanel } from './panel';
import { mountViewer } from './viewer';
import './styles.css';

function App() {
  const [teamId, setTeamId] = useQueryParam('team_id');
  const [projectId, setProjectId] = useQueryParam('project_id');
  const [imageId, setImageId] = useQueryParam('image_id');
  const target = useMemo(() => ({ teamId, projectId, imageId }), [teamId, projectId, imageId]);
  const [payload, setPayload] = useState<PreviewPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const canvasRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  const load = useCallback(async (projectId: string, imageId: string) => {
    setLoading(true);
    setError('');
    setPayload(null);
    try {
      const query = new URLSearchParams({ project_id: projectId, image_id: imageId });
      const response = await fetch(`/api/preview?${query}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? response.statusText);
      setPayload(body as PreviewPayload);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!projectId || !imageId) {
      setLoading(false);
      setPayload(null);
      setError('');
      return;
    }
    void load(projectId, imageId);
  }, [projectId, imageId, load]);

  const handleSelect = useCallback(
    (next: Target) => {
      setTeamId(next.teamId);
      setProjectId(next.projectId);
      setImageId(next.imageId);
    },
    [setTeamId, setProjectId, setImageId],
  );

  useEffect(() => {
    const panel = panelRef.current;
    if (!payload) {
      if (panel) mountPanel(panel)(null);
      return;
    }

    const preview = previewRef.current;
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    const overlay = overlayRef.current;
    const zoom = zoomRef.current;
    if (!preview || !canvas || !stage || !overlay || !zoom || !panel) return;

    preview.innerHTML = payload.html;
    const updatePanel = mountPanel(panel);
    const unmountViewer = mountViewer({
      canvas,
      stage,
      overlay,
      zoomLabel: zoom,
      artboardWidth: payload.width,
      artboardHeight: payload.height,
      nodes: new Map(payload.nodes.map((node) => [node.id, node] as const)),
      onSelectionChange: updatePanel,
    });

    return () => {
      unmountViewer();
      preview.innerHTML = '';
    };
  }, [payload]);

  return (
    <div className="app">
      <header className="toolbar">
        <div className="selector">
          <TargetSelector level="image" value={target} onChange={handleSelect} />
        </div>
        <div className={`status${error ? ' error' : ''}`} title={error || undefined}>
          {loading
            ? '加载中…'
            : error || (payload ? `${payload.width} × ${payload.height}` : '选择设计图后预览')}
        </div>
      </header>

      <div className="canvas" ref={canvasRef}>
        <div className="stage" ref={stageRef}>
          <div ref={previewRef} />
        </div>
        <div className="overlay" ref={overlayRef}>
          <div className="hover-box" />
        </div>
        <div className="zoom" ref={zoomRef} />
      </div>

      <aside className="panel" ref={panelRef} />
    </div>
  );
}

mountApp(<App />);
