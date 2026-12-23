import {
  ActionIcon,
  Badge,
  Button,
  Code,
  Divider,
  Group,
  NavLink,
  Paper,
  ScrollArea,
  Stack,
  Text,
  ThemeIcon,
  Tooltip,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconArrowsMaximize,
  IconFocusCentered,
  IconLayoutGrid,
  IconLock,
  IconLockOpen,
  IconMinus,
  IconPlus,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ImageSummary } from '../../../api';
import { TargetSelector } from '../../preview/TargetSelector';
import type { Target } from '../../preview/types';
import { useQueryParam } from '../../preview/useQueryParam';
import { runGroupAlgorithm } from './algorithm';
import { GroupBoard, type GroupBoardHandle } from './GroupBoard';
import { useHistory } from './history';
import { createItemAt, formatZoom, groupPalette, type Point } from './model';
import { type ParsedImages, parseImagesData } from './payload';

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
  const [teamId, setTeamId] = useQueryParam('team_id');
  const [projectId, setProjectId] = useQueryParam('project_id');
  const target = useMemo(() => ({ teamId, projectId }), [teamId, projectId]);
  const [selectedGroup, setSelectedGroup] = useState<number | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [locked, setLocked] = useState(true);
  const [zoomScale, setZoomScale] = useState(1);
  const [fitSignal, setFitSignal] = useState(1);
  const [loadingBoard, setLoadingBoard] = useState(false);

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
    (parsed: ParsedImages) => {
      resetDataset(parsed);
      clearSelection();
      setFitSignal((value) => value + 1);
      showStatus(`已加载 ${parsed.items.length} 张画板 · ${parsed.name}`);
    },
    [clearSelection, showStatus],
  );

  const loadBoard = useCallback(
    async (projectId: string) => {
      setLoadingBoard(true);
      try {
        const query = new URLSearchParams({ project_id: projectId });
        const response = await fetch(`/api/board?${query}`);
        const body = await response.json();
        if (!response.ok) throw new Error(body.message ?? response.statusText);
        loadPayload(parseImagesData(body));
      } catch (error) {
        showStatus(errorMessage(error), true);
      } finally {
        setLoadingBoard(false);
      }
    },
    [loadPayload, showStatus],
  );

  useEffect(() => {
    if (!projectId) {
      resetDataset({ items: [], name: '' });
      clearSelection();
      return;
    }
    void loadBoard(projectId);
  }, [projectId, loadBoard, resetDataset, clearSelection]);

  const handleSelect = useCallback(
    (next: Target) => {
      setTeamId(next.teamId);
      setProjectId(next.projectId);
    },
    [setTeamId, setProjectId],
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
              <Text size="xs" fw={700} c="dimmed" tt="uppercase">
                数据
              </Text>
              <TargetSelector level="project" value={target} onChange={handleSelect} />
              <Text size="xs" c="dimmed" className="ellipsis">
                {loadingBoard
                  ? '加载中…'
                  : `${dataset.name || '未选择项目'} · ${dataset.items.length} 画板 · ${groups.length} 组`}
              </Text>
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
                从左侧选择项目加载画板；解锁后双击画布空白处可新建节点
              </Text>
            </Stack>
          </Paper>
        ) : null}
      </main>
    </div>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
