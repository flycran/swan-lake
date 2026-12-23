/**
 * 预览页通用的团队 / 项目 / 设计图选择器。
 *
 * 受控组件：`value` 是已选目标，`onChange` 在选到目标层级或清空时触发。
 * 搜索框受控：普通文本走 Cascader 搜索，识别为链接时直接解析参数并定位。
 */
import { ActionIcon, Cascader, type CascaderProps, Group, Text } from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildCascaderOptions,
  looksLikeTargetUrl,
  parseTargetFromUrl,
  resolveTargetPath,
  TARGET_DEPTH,
  targetFromPath,
} from './target';
import type { Catalog, SelectLevel, Target } from './types';

const PLACEHOLDER: Record<SelectLevel, string> = {
  team: '搜索团队或粘贴链接',
  project: '搜索项目或粘贴链接',
  image: '搜索设计图或粘贴链接',
};

export interface TargetSelectorProps extends Omit<CascaderProps, 'value' | 'onChange' | 'data'> {
  /** 选到哪一级算完成 */
  level: SelectLevel;
  /** 已选目标；由页面状态控制 */
  value: Target;
  /** 选到目标层级或清空时触发 */
  onChange: (target: Target) => void;
}

export function TargetSelector({ level, value, onChange, ...rest }: TargetSelectorProps) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const [path, setPath] = useState<string[] | null>(null);
  const [searchValue, setSearchValue] = useState('');
  const [searchError, setSearchError] = useState('');

  const fetchCatalog = useCallback(async () => {
    setCatalogError('');
    try {
      const response = await fetch('/api/catalog');
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? response.statusText);
      setCatalog(body as Catalog);
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : String(error));
    }
  }, []);

  useEffect(() => {
    void fetchCatalog();
  }, [fetchCatalog]);

  // 外部 value 变化（深链、前进后退、清空）时同步 Cascader 路径
  useEffect(() => {
    if (!catalog) return;
    setPath(resolveTargetPath(catalog, value, level));
  }, [catalog, level, value]);

  const data = useMemo(
    () => (catalog ? buildCascaderOptions(catalog, level) : []),
    [catalog, level],
  );

  const handleChange = useCallback(
    (next: string[] | null) => {
      setSearchError('');
      setPath(next);
      if (!next) {
        onChange({});
        return;
      }
      if (next.length >= TARGET_DEPTH[level]) {
        onChange(targetFromPath(next, level));
      }
    },
    [level, onChange],
  );

  const handleSearchChange = useCallback(
    (next: string) => {
      if (!catalog || !looksLikeTargetUrl(next)) {
        setSearchError('');
        setSearchValue(next);
        return;
      }

      const target = parseTargetFromUrl(next);
      if (!target.teamId && !target.projectId && !target.imageId) {
        setSearchError('链接中没有目标参数');
        setSearchValue(next);
        return;
      }

      const nextPath = resolveTargetPath(catalog, target, level);
      if (!nextPath) {
        setSearchError('目录中没有找到链接指向的目标');
        setSearchValue(next);
        return;
      }

      setSearchError('');
      setSearchValue('');
      setPath(nextPath);
      onChange(targetFromPath(nextPath, level));
    },
    [catalog, level, onChange],
  );

  if (catalogError) {
    return (
      <Group gap="xs" wrap="nowrap" style={{ width: '100%' }}>
        <Text size="xs" c="red" style={{ flex: 1 }}>
          目录加载失败：{catalogError}
        </Text>
        <ActionIcon
          variant="default"
          size="input-sm"
          title="重新加载目录"
          aria-label="重新加载目录"
          onClick={() => void fetchCatalog()}
        >
          <IconRefresh size={16} />
        </ActionIcon>
      </Group>
    );
  }

  return (
    <Cascader
      maxDropdownHeight={320}
      {...rest}
      data={data}
      value={path}
      onChange={handleChange}
      closeOnSelect
      searchable
      comboboxProps={{ withinPortal: true, width: 'max-content' }}
      searchValue={searchValue}
      onSearchChange={handleSearchChange}
      clearable
      placeholder={catalog ? PLACEHOLDER[level] : '加载目录…'}
      nothingFoundMessage={searchError || '没有匹配项'}
      formatValue={({ options }) => String(options[options.length - 1]?.label ?? '')}
    />
  );
}
