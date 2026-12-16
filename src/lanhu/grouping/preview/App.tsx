import {
  ActionIcon,
  Badge,
  Button,
  Code,
  Divider,
  FileButton,
  Group,
  Modal,
  NavLink,
  Paper,
  ScrollArea,
  Stack,
  Text,
  Textarea,
  ThemeIcon,
  Tooltip,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconArrowsMaximize,
  IconClipboardText,
  IconFocusCentered,
  IconLayoutGrid,
  IconLock,
  IconLockOpen,
  IconMinus,
  IconPlus,
  IconTrash,
  IconUpload,
  IconX,
} from '@tabler/icons-react';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ImageSummary } from '../../../api';
import { runGroupAlgorithm } from './algorithm';
import { GroupBoard, type GroupBoardHandle } from './GroupBoard';
import { useHistory } from './history';
import { createItemAt, formatZoom, groupPalette, type Point } from './model';
import { type ParsedImages, parseImagesPayload } from './payload';

export function App() {
  const {
    current: dataset,
    canRedo,
    canUndo,
    redo: redoDataset,
    reset: resetDataset,
    undo: undoDataset,
    update: setDataset,
  } = useHistory<ParsedImages>({ items: [], name: '' });
  const [selectedGroup, setSelectedGroup] = useState<number | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [locked, setLocked] = useState(true);
  const [zoomScale, setZoomScale] = useState(1);
  const [fitSignal, setFitSignal] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);

  const boardRef = useRef<GroupBoardHandle>(null);
  const zoomFrameRef = useRef<number | null>(null);
  const pendingZoomScaleRef = useRef(1);

  const showStatus = useCallback((message: string, error = false) => {
    notifications.show({
      message,
      color: error ? 'red' : 'teal',
      autoClose: error ? 6000 : 2400,
      withBorder: true,
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedGroup(null);
    setSelectedItemId(null);
  }, []);

  const { groups, algorithmError } = useMemo(() => {
    try {
      return {
        groups: runGroupAlgorithm(dataset.items),
        algorithmError: null as string | null,
      };
    } catch (error) {
      return { groups: [] as ImageSummary[][], algorithmError: errorMessage(error) };
    }
  }, [dataset.items]);

  useEffect(() => {
    if (algorithmError) showStatus(algorithmError, true);
  }, [algorithmError, showStatus]);

  useEffect(() => {
    if (selectedGroup !== null && selectedGroup >= groups.length) clearSelection();
  }, [clearSelection, groups.length, selectedGroup]);

  const loadPayload = useCallback(
    (parsed: ParsedImages, source: string) => {
      resetDataset(parsed);
      clearSelection();
      setFitSignal((value) => value + 1);
      showStatus(`已加载 ${parsed.items.length} 张画板 · ${parsed.name || source}`);
    },
    [clearSelection, showStatus],
  );

  const applyPayload = useCallback(
    (text: string, source: string) => {
      loadPayload(parseImagesPayload(text), source);
    },
    [loadPayload],
  );

  const handleFile = useCallback(
    async (file: File | null) => {
      if (!file) return;
      try {
        loadPayload(parseImagesPayload(await file.text()), file.name);
      } catch (error) {
        showStatus(errorMessage(error), true);
      }
    },
    [loadPayload, showStatus],
  );

  const handleItemsChange = useCallback(
    (items: ImageSummary[]) => {
      setDataset((current) => ({ ...current, items }));
      clearSelection();
    },
    [clearSelection],
  );

  const handleCreateItem = useCallback(
    (position: Point) => {
      setDataset((current) => ({
        ...current,
        items: [...current.items, createItemAt(current.items, position)],
      }));
      clearSelection();
    },
    [clearSelection],
  );

  const handleDeleteItem = useCallback(
    (itemId: string | null) => {
      if (!itemId || locked) return;
      setDataset((current) => ({
        ...current,
        items: current.items.filter((item) => item.id !== itemId),
      }));
      clearSelection();
    },
    [clearSelection, locked, setDataset],
  );

  const handleSelectGroup = useCallback((index: number | null) => {
    setSelectedGroup(index);
  }, []);

  const handleZoomChange = useCallback((scale: number) => {
    pendingZoomScaleRef.current = scale;
    if (zoomFrameRef.current !== null) return;
    zoomFrameRef.current = requestAnimationFrame(() => {
      zoomFrameRef.current = null;
      setZoomScale(pendingZoomScaleRef.current);
    });
  }, []);

  useEffect(
    () => () => {
      if (zoomFrameRef.current !== null) cancelAnimationFrame(zoomFrameRef.current);
    },
    [],
  );

  const handleUndo = useCallback(() => {
    undoDataset();
    clearSelection();
  }, [clearSelection, undoDataset]);

  const handleRedo = useCallback(() => {
    redoDataset();
    clearSelection();
  }, [clearSelection, redoDataset]);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) {
        return;
      }
      const text = event.clipboardData?.getData('text');
      if (!text) return;
      const trimmed = text.trim();
      if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return;
      try {
        applyPayload(trimmed, '剪贴板');
        event.preventDefault();
      } catch (error) {
        showStatus(errorMessage(error), true);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [applyPayload, showStatus]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [role="dialog"]')) return;
      if (event.key === 'Escape') clearSelection();
      if (event.key === 'f' || event.key === 'F') boardRef.current?.fitAll();
      if ((event.key === 'Delete' || event.key === 'Backspace') && !locked) {
        event.preventDefault();
        handleDeleteItem(selectedItemId);
        return;
      }

      if (!event.ctrlKey && !event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) handleRedo();
        else handleUndo();
      } else if (key === 'y') {
        event.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearSelection, handleDeleteItem, handleRedo, handleUndo, locked, selectedItemId]);

  const selectedPalette = selectedGroup !== null ? groupPalette(selectedGroup) : null;
  const selectedGroupImages = selectedGroup !== null ? groups[selectedGroup] : undefined;

  return (
    <div className="app">
      <aside className="sidebar">
        <Group className="brand" gap="sm" wrap="nowrap">
          <ThemeIcon
            size={34}
            radius="md"
            variant="gradient"
            gradient={{ from: 'cyan', to: 'indigo', deg: 135 }}
          >
            <IconLayoutGrid size={19} />
          </ThemeIcon>
          <div>
            <Text fw={700} size="sm">
              分组算法可视化
            </Text>
            <Text size="xs" c="dimmed" ff="monospace">
              images list → Item[][]
            </Text>
          </div>
        </Group>

        <ScrollArea className="sidebar-scroll" type="auto" offsetScrollbars>
          <Stack gap="md" p="md">
            <Stack gap={8}>
              <Group justify="space-between" gap="xs" wrap="nowrap">
                <Text size="xs" fw={700} c="dimmed" tt="uppercase">
                  数据
                </Text>
                <Text size="xs" c="dimmed" className="ellipsis" maw={150}>
                  {dataset.name}
                </Text>
              </Group>
              <Text size="xs" c="dimmed" className="ellipsis">
                {dataset.items.length} 画板 · {groups.length} 组
              </Text>
              <Group gap="xs">
                <Button
                  size="xs"
                  leftSection={<IconClipboardText size={14} />}
                  onClick={() => setDialogOpen(true)}
                >
                  粘贴 JSON
                </Button>
                <FileButton onChange={handleFile} accept=".json,application/json">
                  {(props) => (
                    <Button
                      {...props}
                      size="xs"
                      variant="default"
                      leftSection={<IconUpload size={14} />}
                    >
                      文件
                    </Button>
                  )}
                </FileButton>
              </Group>
            </Stack>

            <Divider />

            <Stack gap={6}>
              <Text size="xs" fw={700} c="dimmed" tt="uppercase">
                组列表
              </Text>
              <Stack gap={2}>
                {groups.length === 0 ? (
                  <Text size="xs" c="dimmed" ta="center" py="md">
                    没有分组结果
                  </Text>
                ) : (
                  groups.map((group, index) => {
                    const palette = groupPalette(index);
                    const first = group[0];
                    return (
                      <NavLink
                        key={`${index}-${first?.id ?? 'empty'}`}
                        component="button"
                        type="button"
                        active={selectedGroup === index}
                        onClick={(event) => {
                          if (event.detail === 2) {
                            boardRef.current?.fitGroup(index);
                            return;
                          }
                          setSelectedGroup((current) => (current === index ? null : index));
                        }}
                        leftSection={
                          <span
                            className="group-dot"
                            style={{ background: palette.chip } as CSSProperties}
                          />
                        }
                        label={`组 ${index + 1}`}
                        description={first?.name ?? '未命名'}
                        rightSection={
                          <Badge size="xs" variant="light" color="gray">
                            {group.length}
                          </Badge>
                        }
                        variant="light"
                        color="blue"
                        noWrap
                        className="group-link"
                        style={
                          {
                            '--group-color': palette.chip,
                            '--nl-color': palette.chip,
                            '--nl-bg': `color-mix(in srgb, ${palette.chip} 11%, white)`,
                            '--nl-hover': `color-mix(in srgb, ${palette.chip} 7%, white)`,
                          } as CSSProperties
                        }
                      />
                    );
                  })
                )}
              </Stack>
            </Stack>

            <Text size="xs" c="dimmed">
              点击组高亮并整体置顶 · 双击组列表定位 · 解锁后可拖拽对齐、双击新建、Delete
              删除选中节点
            </Text>
          </Stack>
        </ScrollArea>
      </aside>

      <main className="workspace">
        <GroupBoard
          ref={boardRef}
          items={dataset.items}
          groups={groups}
          selectedGroup={selectedGroup}
          locked={locked}
          fitSignal={fitSignal}
          onItemsChange={handleItemsChange}
          onCreateItem={handleCreateItem}
          onSelectedItemIdChange={setSelectedItemId}
          onSelectGroup={handleSelectGroup}
          onZoomChange={handleZoomChange}
        />

        <Paper className="board-toolbar" shadow="md" withBorder p={6} radius="md">
          <Group gap={4} wrap="nowrap">
            <Tooltip
              label={locked ? '解锁节点编辑：可拖动、缩放节点' : '锁定节点编辑：禁止拖动、缩放节点'}
              withArrow
            >
              <Button
                size="xs"
                variant={locked ? 'light' : 'default'}
                color={locked ? 'yellow' : 'gray'}
                leftSection={locked ? <IconLock size={14} /> : <IconLockOpen size={14} />}
                onClick={() => setLocked((value) => !value)}
              >
                {locked ? '锁定' : '解锁'}
              </Button>
            </Tooltip>
            <Divider orientation="vertical" />
            <Tooltip label="撤销 · Ctrl/⌘+Z" withArrow>
              <ActionIcon
                variant="default"
                size="lg"
                disabled={!canUndo}
                onClick={handleUndo}
                aria-label="撤销"
              >
                <IconArrowBackUp size={16} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="重做 · Ctrl/⌘+Shift+Z" withArrow>
              <ActionIcon
                variant="default"
                size="lg"
                disabled={!canRedo}
                onClick={handleRedo}
                aria-label="重做"
              >
                <IconArrowForwardUp size={16} />
              </ActionIcon>
            </Tooltip>
            <Divider orientation="vertical" />
            <Tooltip label="删除选中节点 · Delete" withArrow>
              <ActionIcon
                variant="default"
                size="lg"
                color="red"
                disabled={!selectedItemId || locked}
                onClick={() => handleDeleteItem(selectedItemId)}
                aria-label="删除选中节点"
              >
                <IconTrash size={16} />
              </ActionIcon>
            </Tooltip>
            <Divider orientation="vertical" />
            <Tooltip label="适应全部画板" withArrow>
              <ActionIcon
                variant="default"
                size="lg"
                onClick={() => boardRef.current?.fitAll()}
                aria-label="适应全部"
              >
                <IconArrowsMaximize size={16} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={selectedGroup !== null ? '聚焦所选组' : '聚焦首组'} withArrow>
              <ActionIcon
                variant="default"
                size="lg"
                onClick={() => boardRef.current?.fitGroup(selectedGroup ?? 0)}
                aria-label="聚焦"
              >
                <IconFocusCentered size={16} />
              </ActionIcon>
            </Tooltip>
            <Divider orientation="vertical" />
            <Tooltip label="缩小" withArrow>
              <ActionIcon
                variant="default"
                size="lg"
                onClick={() => boardRef.current?.zoomBy(1 / 1.25)}
                aria-label="缩小"
              >
                <IconMinus size={16} />
              </ActionIcon>
            </Tooltip>
            <Code className="zoom-value">{formatZoom(zoomScale)}</Code>
            <Tooltip label="放大" withArrow>
              <ActionIcon
                variant="default"
                size="lg"
                onClick={() => boardRef.current?.zoomBy(1.25)}
                aria-label="放大"
              >
                <IconPlus size={16} />
              </ActionIcon>
            </Tooltip>
          </Group>
        </Paper>

        {selectedGroup !== null && selectedPalette && selectedGroupImages ? (
          <Paper className="selection-badge" shadow="md" withBorder p="xs" radius="md">
            <Group gap="xs" wrap="nowrap">
              <span
                className="group-dot"
                style={{ background: selectedPalette.chip } as CSSProperties}
              />
              <Text size="sm" fw={600}>
                当前：组 {selectedGroup + 1}
              </Text>
              <Badge size="sm" variant="light">
                {selectedGroupImages.length} 张
              </Badge>
              <ActionIcon
                size="sm"
                variant="subtle"
                color="gray"
                onClick={() => setSelectedGroup(null)}
                aria-label="清除选择"
              >
                <IconX size={14} />
              </ActionIcon>
            </Group>
          </Paper>
        ) : null}

        <Text className="board-hint" size="xs" c="dimmed">
          解锁后双击空白处新建节点 · 画布始终可缩放/平移 ·{' '}
          {locked ? '节点编辑已锁定' : '可拖动/缩放节点'}
        </Text>
        {dataset.items.length === 0 ? (
          <Paper className="empty-state" shadow="md" withBorder radius="md" p="md">
            <Stack align="center" gap={4}>
              <Text fw={600}>空白画布</Text>
              <Text size="xs" c="dimmed" ta="center">
                解锁后双击画布空白处新建节点；也可以粘贴 / 导入 images JSON
              </Text>
            </Stack>
          </Paper>
        ) : null}
      </main>

      <DataModal
        opened={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onApply={(text) => applyPayload(text, '手动输入')}
      />
    </div>
  );
}

interface DataModalProps {
  opened: boolean;
  onClose: () => void;
  onApply: (text: string) => void;
}

function DataModal({ opened, onClose, onApply }: DataModalProps) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (opened) setError('');
  }, [opened]);

  const readClipboard = async () => {
    try {
      setText(await navigator.clipboard.readText());
      setError('');
    } catch (readError) {
      setError(errorMessage(readError));
    }
  };

  const apply = () => {
    try {
      onApply(text);
      onClose();
    } catch (applyError) {
      setError(errorMessage(applyError));
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title="粘贴 images 列表" size="xl" centered>
      <Stack gap="sm">
        <Text size="xs" c="dimmed">
          支持 /api/project/images 完整响应、data.images、裸 images 数组，或 {'{ name, items }'}{' '}
          形式。也可以直接 Ctrl+V 粘贴到页面。
        </Text>
        <Textarea
          value={text}
          onChange={(event) => setText(event.currentTarget.value)}
          autosize
          minRows={12}
          maxRows={22}
          spellCheck={false}
          placeholder='{"code":"00000","data":{"name":"项目名","images":[...]}}'
          styles={{
            input: {
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
              fontSize: 12,
            },
          }}
        />
        <Text size="xs" c="red" mih={18}>
          {error}
        </Text>
        <Group justify="space-between">
          <Group gap="xs">
            <Button
              variant="default"
              size="xs"
              leftSection={<IconClipboardText size={14} />}
              onClick={readClipboard}
            >
              读取剪贴板
            </Button>
            <Button
              variant="subtle"
              size="xs"
              color="gray"
              onClick={() => {
                setText('');
                setError('');
              }}
            >
              清空
            </Button>
          </Group>
          <Group gap="xs">
            <Button variant="default" onClick={onClose}>
              取消
            </Button>
            <Button onClick={apply}>解析并运行</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
