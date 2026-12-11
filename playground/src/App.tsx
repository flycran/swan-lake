import { type FormEvent, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { normalizeRect, parseImagesPayload } from './images-payload';
import { KonvaBoard, type KonvaBoardHandle } from './KonvaBoard';
import { partitionBlocks, partitionRectLayout, type Rect } from './layout';
import { layoutSamples } from './samples';

const initialIndex = Math.max(
  0,
  layoutSamples.findIndex((sample) => sample.name === 'grid-3x2'),
);
const initialSample = layoutSamples[initialIndex]!;

interface StatusMessage {
  text: string;
  error: boolean;
}

export function App() {
  const [caseName, setCaseName] = useState(initialSample.name);
  const [caseNote, setCaseNote] = useState(initialSample.note);
  const [items, setItems] = useState<Rect[]>(() =>
    initialSample.items.map((item) => ({ ...item })),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [gridSize, setGridSize] = useState(10);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [rowEpsilon, setRowEpsilon] = useState(6);
  const [rowGapFactor, setRowGapFactor] = useState(0.6);
  const [extraVerticalGap, setExtraVerticalGap] = useState(0);
  const [horizontalGap, setHorizontalGap] = useState(0);
  const [blockPadding, setBlockPadding] = useState(14);
  const [presetIndex, setPresetIndex] = useState(String(initialIndex));
  const [fitSignal, setFitSignal] = useState(0);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [status, setStatus] = useState<StatusMessage | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const statusTimer = useRef<number | undefined>(undefined);
  const boardRef = useRef<KonvaBoardHandle>(null);

  const result = useMemo(() => {
    try {
      return partitionRectLayout(items, { rowEpsilon });
    } catch {
      return null;
    }
  }, [items, rowEpsilon]);

  const cellById = useMemo(
    () => new Map((result?.cells ?? []).map((cell) => [cell.id, cell])),
    [result],
  );
  const blocks = useMemo(
    () =>
      result
        ? partitionBlocks(result, items, { rowGapFactor, extraVerticalGap, horizontalGap })
        : [],
    [result, items, rowGapFactor, extraVerticalGap, horizontalGap],
  );
  const idKey = useMemo(() => items.map((item) => item.id).join('\u0000'), [items]);
  const allIds = useMemo(() => new Set(items.map((item) => item.id)), [idKey]);

  const showStatus = useCallback((text: string, error = false) => {
    setStatus({ text, error });
    if (statusTimer.current !== undefined) window.clearTimeout(statusTimer.current);
    statusTimer.current = window.setTimeout(() => setStatus(null), 2600);
  }, []);

  const loadItems = useCallback((name: string, note: string, nextItems: Rect[], fit = true) => {
    setCaseName(name);
    setCaseNote(note);
    setItems(nextItems);
    setSelectedId(null);
    if (fit) setFitSignal((value) => value + 1);
  }, []);

  const loadSample = useCallback(
    (index: number) => {
      const sample = layoutSamples[index];
      if (!sample) return;
      setPresetIndex(String(index));
      loadItems(
        sample.name,
        sample.note,
        sample.items.map((item) => ({ ...item })),
      );
      showStatus(`已加载 ${sample.name}`);
    },
    [loadItems, showStatus],
  );

  const applyPayload = useCallback(
    (text: string, source: string) => {
      const parsed = parseImagesPayload(text);
      partitionRectLayout(parsed.items);
      loadItems(parsed.name || source, `从 ${source} 导入`, parsed.items);
      setPresetIndex('');
      showStatus(`已渲染 ${parsed.items.length} 个画板`);
    },
    [loadItems, showStatus],
  );

  useEffect(() => {
    const handler = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, dialog')) return;
      const text = event.clipboardData?.getData('text');
      if (!text) return;
      const trimmed = text.trim();
      if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return;
      try {
        applyPayload(trimmed, '剪贴板');
        event.preventDefault();
      } catch {
        // 不是 images 响应时忽略。
      }
    };
    window.addEventListener('paste', handler);
    return () => window.removeEventListener('paste', handler);
  }, [applyPayload]);

  const handleSelect = useCallback((id: string | null) => setSelectedId(id), []);
  const handleInvalid = useCallback((message: string) => showStatus(message, true), [showStatus]);

  const handleChangeItem = useCallback((id: string, patch: Partial<Rect>) => {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  const handleDelete = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
    setSelectedId((current) => (current === id ? null : current));
  }, []);

  const resetBlockOptions = useCallback(() => {
    setRowEpsilon(6);
    setRowGapFactor(0.6);
    setExtraVerticalGap(0);
    setHorizontalGap(0);
    setBlockPadding(14);
  }, []);

  const snapAll = useCallback(() => {
    setItems((prev) =>
      prev.map((item) => ({
        ...item,
        x: snap(item.x, gridSize),
        y: snap(item.y, gridSize),
      })),
    );
    showStatus(`已按 ${gridSize}px 吸附`);
  }, [gridSize, showStatus]);

  const clearAll = useCallback(() => {
    setPresetIndex('');
    loadItems('自定义', '空白案例', []);
    showStatus('已清空');
  }, [loadItems, showStatus]);

  const addItem = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      try {
        const id = String(form.get('id') ?? '').trim() || nextId(items);
        if (items.some((item) => item.id === id)) throw new Error(`id 重复：${id}`);
        const item = normalizeRect({
          id,
          x: Number(form.get('x')),
          y: Number(form.get('y')),
          w: Number(form.get('w')),
          h: Number(form.get('h')),
        });
        partitionRectLayout([...items, item]);
        setItems((prev) => [...prev, item]);
        event.currentTarget.reset();
        showStatus(`已添加 ${id}（画布未缩放）`);
      } catch (error) {
        showStatus(error instanceof Error ? error.message : '添加失败', true);
      }
    },
    [items, showStatus],
  );

  const exportJson = useCallback(() => {
    const data = JSON.stringify({ name: caseName, items }, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${safeFileName(caseName)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    showStatus('已导出 JSON');
  }, [caseName, items, showStatus]);

  const copyJson = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify({ name: caseName, items }, null, 2));
      showStatus('已复制 JSON');
    } catch {
      showStatus('复制失败，请用导出 JSON', true);
    }
  }, [caseName, items, showStatus]);

  const importFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      try {
        applyPayload(await file.text(), file.name);
      } catch (error) {
        showStatus(error instanceof Error ? error.message : '导入失败', true);
      }
    },
    [applyPayload, showStatus],
  );

  const openPaste = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      const trimmed = text.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          applyPayload(trimmed, '剪贴板');
          return;
        } catch {
          // 剪贴板不是 images 响应时，退回手动粘贴弹窗。
        }
      }
    } catch {
      // 没有剪贴板权限时打开弹窗。
    }
    setPasteOpen(true);
  }, [applyPayload]);

  const jsonText = useMemo(
    () =>
      JSON.stringify(
        {
          name: caseName,
          items,
          result: result
            ? {
                rows: result.rows.map((row) => ({
                  y: row.y,
                  items: row.items.map((item) => item.id),
                })),
                columns: result.columns.map((column) => ({
                  x: column.x,
                  w: column.w,
                  items: column.items.map((item) => item.id),
                })),
                continuations: result.continuations.map((item) => item.id),
                blocks: blocks.map((block) => ({
                  index: block.index,
                  bounds: block.bounds,
                  rowIndexes: block.rowIndexes,
                  items: block.items.map((item) => item.id),
                })),
              }
            : null,
        },
        null,
        2,
      ),
    [blocks, caseName, items, result],
  );

  return (
    <div className="page">
      <header className="hero">
        <div>
          <h1>布局划分实验台</h1>
          <p>React + Konva · 单块布局 · 行 / 列 / 行下列 · 拖拽、缩放、粘贴 images 响应</p>
        </div>
        <div className="legend">
          <span className="chip row-chip">同色 = 同一行</span>
          <span className="chip cont-chip">橙色虚线 = 行下列</span>
        </div>
      </header>

      <div className="toolbar">
        <label className="field preset-field">
          <span>样本</span>
          <select
            value={presetIndex}
            onChange={(event) => {
              const value = event.target.value;
              if (value === '') return;
              loadSample(Number(value));
            }}
          >
            <option value="">自定义</option>
            {layoutSamples.map((sample, index) => (
              <option key={sample.name} value={index}>
                {sample.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>网格</span>
          <select
            value={gridSize}
            onChange={(event) => setGridSize(Number(event.target.value) || 10)}
          >
            <option value={10}>10px</option>
            <option value={20}>20px</option>
            <option value={50}>50px</option>
            <option value={100}>100px</option>
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={snapEnabled}
            onChange={(event) => setSnapEnabled(event.target.checked)}
          />
          吸附网格
        </label>
        <button type="button" onClick={snapAll}>
          全部吸附
        </button>
        <button type="button" onClick={clearAll}>
          清空
        </button>
        <button type="button" onClick={exportJson}>
          导出 JSON
        </button>
        <button type="button" onClick={copyJson}>
          复制 JSON
        </button>
        <label className="file-btn">
          导入 JSON
          <input
            type="file"
            accept="application/json,.json"
            onChange={(event) => {
              void importFile(event.target.files?.[0]);
              event.currentTarget.value = '';
            }}
          />
        </label>
        <button
          type="button"
          onClick={() => {
            void openPaste();
          }}
        >
          粘贴 images
        </button>
        <span className={`status ${status ? 'show' : ''} ${status?.error ? 'error' : ''}`}>
          {status?.text}
        </span>
      </div>

      <main className={pasteOpen ? 'workspace dialog-open' : 'workspace'}>
        <section className="canvas-card">
          <div className="canvas-head">
            <div>
              <strong>{caseName}</strong>
              <span className="case-note">{caseNote}</span>
            </div>
            <div className="hint">
              拖动矩形移动 · 点击后拖角点缩放 · Alt 精细移动 · 空白处平移 · 滚轮缩放
            </div>
          </div>
          <div className="canvas-wrap">
            <KonvaBoard
              ref={boardRef}
              items={items}
              result={result}
              blocks={blocks}
              blockPadding={blockPadding}
              selectedId={selectedId}
              gridSize={gridSize}
              snapEnabled={snapEnabled}
              fitSignal={fitSignal}
              onSelect={handleSelect}
              onChangeItem={handleChangeItem}
              onZoomChange={setZoomPercent}
            />
          </div>
          <div className="canvas-tools">
            <button type="button" title="缩小" onClick={() => boardRef.current?.zoomBy(1 / 1.25)}>
              −
            </button>
            <span className="zoom-label">{zoomPercent}%</span>
            <button type="button" title="放大" onClick={() => boardRef.current?.zoomBy(1.25)}>
              +
            </button>
            <button
              type="button"
              title="回到适应视图"
              onClick={() => boardRef.current?.resetView()}
            >
              100%
            </button>
            <button type="button" title="适应画布" onClick={() => boardRef.current?.fit()}>
              适应
            </button>
          </div>
        </section>

        <aside className="sidebar">
          <section className="stats">
            <div className="stat">
              <b>{result?.rows.length ?? 0}</b>
              <span>行</span>
            </div>
            <div className="stat">
              <b>{result?.columns.length ?? 0}</b>
              <span>列</span>
            </div>
            <div className="stat">
              <b>{result?.continuations.length ?? 0}</b>
              <span>行下列</span>
            </div>
            <div className="stat">
              <b>{blocks.length}</b>
              <span>块</span>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>布局参数</h2>
              <button type="button" className="reset-link" onClick={resetBlockOptions}>
                恢复默认
              </button>
            </div>
            <div className="block-options">
              <label className="option-row">
                <span>行容差</span>
                <input
                  type="range"
                  min={0}
                  max={12}
                  step={0.5}
                  value={rowEpsilon}
                  onChange={(event) => setRowEpsilon(Number(event.target.value))}
                />
                <output>{rowEpsilon}px</output>
              </label>
              <label className="option-row">
                <span>垂直系数</span>
                <input
                  type="range"
                  min={0}
                  max={3}
                  step={0.1}
                  value={rowGapFactor}
                  onChange={(event) => setRowGapFactor(Number(event.target.value))}
                />
                <output>{rowGapFactor.toFixed(1)}</output>
              </label>
              <label className="option-row">
                <span>额外垂距</span>
                <input
                  type="range"
                  min={0}
                  max={400}
                  step={10}
                  value={extraVerticalGap}
                  onChange={(event) => setExtraVerticalGap(Number(event.target.value))}
                />
                <output>{extraVerticalGap}</output>
              </label>
              <label
                className="option-row"
                title="0 = 自动：取行内常规间距的 2 倍，或画板宽度的 25%"
              >
                <span>水平容差</span>
                <input
                  type="range"
                  min={0}
                  max={300}
                  step={5}
                  value={horizontalGap}
                  onChange={(event) => setHorizontalGap(Number(event.target.value))}
                />
                <output>{horizontalGap === 0 ? '自动' : `${horizontalGap}px`}</output>
              </label>
              <label className="option-row">
                <span>块内边距</span>
                <input
                  type="range"
                  min={0}
                  max={40}
                  step={1}
                  value={blockPadding}
                  onChange={(event) => setBlockPadding(Number(event.target.value))}
                />
                <output>{blockPadding}</output>
              </label>
              <p className="option-help">
                行容差用于吸收真实数据里 1～2px 的 top y
                偏差；垂直系数/额外垂距控制上下块合并，水平容差控制左右块合并。
              </p>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>添加矩形</h2>
              <span>id 可留空自动生成</span>
            </div>
            <form className="add-form" onSubmit={addItem}>
              <label>
                id
                <input name="id" placeholder="自动" />
              </label>
              <label>
                x<input name="x" type="number" step="1" defaultValue={0} />
              </label>
              <label>
                y<input name="y" type="number" step="1" defaultValue={0} />
              </label>
              <label>
                w<input name="w" type="number" min="1" step="1" defaultValue={100} />
              </label>
              <label>
                h<input name="h" type="number" min="1" step="1" defaultValue={100} />
              </label>
              <button type="submit">添加</button>
            </form>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>矩形</h2>
              <span>{items.length} 个</span>
            </div>
            <div className="items">
              {items.length === 0 ? (
                <div className="empty">还没有矩形</div>
              ) : (
                items.map((item, index) => (
                  <ItemRow
                    key={`${item.id}-${item.x}-${item.y}-${item.w}-${item.h}`}
                    item={item}
                    index={index}
                    cellKind={cellById.get(item.id)?.kind}
                    cellRow={cellById.get(item.id)?.row}
                    cellColumn={cellById.get(item.id)?.column}
                    selected={item.id === selectedId}
                    allIds={allIds}
                    onSelect={handleSelect}
                    onChange={handleChangeItem}
                    onDelete={handleDelete}
                    onInvalid={handleInvalid}
                  />
                ))
              )}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>算法结果</h2>
              <span>实时更新</span>
            </div>
            <div className="result">
              {result?.rows.map((row, index) => (
                <div className="kv" key={`row-${index}`}>
                  <span>R{index}</span>
                  <code>{row.items.map((item) => item.id).join(', ')}</code>
                </div>
              ))}
              {result?.columns.map((column, index) => (
                <div className="kv" key={`col-${index}`}>
                  <span>C{index}</span>
                  <code>
                    x={formatNumber(column.x)} w={formatNumber(column.w)} ·{' '}
                    {column.items.map((item) => item.id).join(', ')}
                  </code>
                </div>
              ))}
              <div className="kv">
                <span>行下列</span>
                <code>{result?.continuations.map((item) => item.id).join(', ') || '无'}</code>
              </div>
            </div>
            <details className="json-details">
              <summary>查看 JSON</summary>
              <pre>{jsonText}</pre>
            </details>
          </section>
        </aside>
      </main>

      <footer className="foot">
        前提：单块、同一行 y 严格相等、同一列 x 与 w 相等。真实接入时把严格相等换成 2～4px epsilon。
      </footer>

      <PasteDialog
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        onRender={(text) => {
          applyPayload(text, '粘贴的 images 响应');
        }}
      />
    </div>
  );
}

interface ItemRowProps {
  item: Rect;
  index: number;
  cellKind?: 'row' | 'continuation';
  cellRow?: number;
  cellColumn?: number;
  selected: boolean;
  allIds: Set<string>;
  onSelect: (id: string) => void;
  onChange: (id: string, patch: Partial<Rect>) => void;
  onDelete: (id: string) => void;
  onInvalid: (message: string) => void;
}

const ItemRow = memo(function ItemRow({
  item,
  index,
  cellKind,
  cellRow,
  cellColumn,
  selected,
  allIds,
  onSelect,
  onChange,
  onDelete,
  onInvalid,
}: ItemRowProps) {
  const commitNumber = (field: 'x' | 'y' | 'w' | 'h', raw: string, input: HTMLInputElement) => {
    const value = Number(raw);
    if (!Number.isFinite(value) || ((field === 'w' || field === 'h') && value <= 0)) {
      input.value = String(item[field]);
      onInvalid(`${field} 必须是有效数字`);
      return;
    }
    onChange(item.id, { [field]: value });
  };

  const commitId = (raw: string, input: HTMLInputElement) => {
    const id = raw.trim();
    if (!id) {
      input.value = item.id;
      onInvalid('id 不能为空');
      return;
    }
    if (id !== item.id && allIds.has(id)) {
      input.value = item.id;
      onInvalid(`id 重复：${id}`);
      return;
    }
    onChange(item.id, { id });
  };

  return (
    <div
      className={`item-row ${selected ? 'selected' : ''}`}
      data-index={index}
      onClick={() => onSelect(item.id)}
    >
      <div className="item-id-line">
        <input
          key={`id-${item.id}`}
          className="id-input"
          defaultValue={item.id}
          onBlur={(event) => commitId(event.target.value, event.target)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
        <span className={`kind ${cellKind === 'continuation' ? 'kind-cont' : 'kind-row'}`}>
          {cellKind
            ? cellKind === 'continuation'
              ? `行下列 · C${cellColumn}`
              : `R${cellRow} · C${cellColumn}`
            : '未计算'}
        </span>
        <button
          type="button"
          className="delete-btn"
          title="删除"
          onClick={(event) => {
            event.stopPropagation();
            onDelete(item.id);
          }}
        >
          ×
        </button>
      </div>
      {item.name ? <div className="item-name">{item.name}</div> : null}
      <div className="numbers">
        {(['x', 'y', 'w', 'h'] as const).map((field) => (
          <label key={field}>
            {field}
            <input
              key={`${field}-${item[field]}`}
              type="number"
              step="1"
              defaultValue={item[field]}
              onBlur={(event) => commitNumber(field, event.target.value, event.target)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
              }}
            />
          </label>
        ))}
      </div>
    </div>
  );
});

interface PasteDialogProps {
  open: boolean;
  onClose: () => void;
  onRender: (text: string) => void;
}

function PasteDialog({ open, onClose, onRender }: PasteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      dialogRef.current?.close();
      return;
    }
    setError('');
    if (textareaRef.current) textareaRef.current.value = '';
    dialogRef.current?.showModal();
    navigator.clipboard
      ?.readText?.()
      .then((clipboard) => {
        if (clipboard.trim() && textareaRef.current) textareaRef.current.value = clipboard;
      })
      .catch(() => undefined);
  }, [open]);

  return (
    <dialog ref={dialogRef} className="paste-dialog" onClose={onClose} onCancel={onClose}>
      <div className="dialog-head">
        <div>
          <h2>粘贴 images 响应</h2>
          <p>
            支持 /api/project/images 完整响应、data.images 数组，或直接粘贴 images 数组。大 JSON
            建议点“读取剪贴板并渲染”。
          </p>
        </div>
        <button type="button" className="dialog-close" onClick={onClose}>
          ×
        </button>
      </div>
      <textarea
        ref={textareaRef}
        defaultValue=""
        wrap="off"
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        placeholder='{"code":"00000","data":{"name":"项目名","images":[...]}}'
      />
      <div className="paste-error">{error}</div>
      <div className="dialog-actions">
        <button
          type="button"
          onClick={async () => {
            try {
              const clipboard = await navigator.clipboard.readText();
              if (!clipboard.trim()) {
                setError('剪贴板为空');
                return;
              }
              onRender(clipboard);
              onClose();
            } catch (readError) {
              setError(readError instanceof Error ? readError.message : '读取剪贴板失败');
            }
          }}
        >
          读取剪贴板并渲染
        </button>
        <button
          type="button"
          onClick={async () => {
            try {
              const clipboard = await navigator.clipboard.readText();
              if (textareaRef.current) textareaRef.current.value = clipboard;
              setError('');
            } catch {
              setError('无法读取剪贴板，请手动粘贴');
            }
          }}
        >
          填入文本框
        </button>
        <button
          type="button"
          onClick={() => {
            if (textareaRef.current) textareaRef.current.value = '';
            setError('');
          }}
        >
          清空
        </button>
        <button type="button" onClick={onClose}>
          取消
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => {
            try {
              onRender(textareaRef.current?.value ?? '');
              onClose();
            } catch (renderError) {
              setError(renderError instanceof Error ? renderError.message : '解析失败');
            }
          }}
        >
          解析并渲染
        </button>
      </div>
    </dialog>
  );
}

function nextId(items: Rect[]): string {
  let index = 1;
  while (items.some((item) => item.id === `n${index}`)) index += 1;
  return `n${index}`;
}

function snap(value: number, step: number): number {
  return Math.round(value / step) * step;
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function safeFileName(name: string): string {
  return name.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '') || 'layout-case';
}
