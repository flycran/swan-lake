/**
 * 预览目标的纯函数：解析外部链接与 Cascader 路径。
 *
 * 页面 URL 的 query 同步由 useQueryParam 处理，这里只服务粘贴进来的蓝湖链接。
 */
import type { CascaderOption } from '@mantine/core';
import type { Catalog, CatalogProject, SelectLevel, Target } from './types';

export const TARGET_DEPTH: Record<SelectLevel, number> = { team: 1, project: 2, image: 4 };

/** 从蓝湖链接或 query 字符串中解析目标 id；hash 路由里的 query 同样支持 */
export function parseTargetFromUrl(input: string): Target {
  const trimmed = input.trim();
  const query = trimmed.includes('?') ? trimmed.slice(trimmed.lastIndexOf('?') + 1) : trimmed;
  const params = new URLSearchParams(query);
  const pick = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const value = params.get(key)?.trim();
      if (value) return value;
    }
    return undefined;
  };
  return {
    teamId: pick('team_id', 'tid'),
    projectId: pick('project_id', 'pid'),
    imageId: pick('image_id'),
  };
}

/** 判断输入是否像蓝湖链接或带目标参数的 query */
export function looksLikeTargetUrl(input: string): boolean {
  const trimmed = input.trim();
  return (
    /^https?:\/\//i.test(trimmed) ||
    /(?:^|[?&])(?:team_id|tid|project_id|pid|image_id)=/i.test(trimmed)
  );
}

export function targetFromPath(path: string[], level: SelectLevel): Target {
  if (level === 'team') return { teamId: path[0] };
  if (level === 'project') return { teamId: path[0], projectId: path[1] };
  return { teamId: path[0], projectId: path[1], imageId: path[3] };
}

/** 构建 Cascader 数据：目标层级为可选叶子，其余层级只负责展开。 */
export function buildCascaderOptions(catalog: Catalog, level: SelectLevel): CascaderOption[] {
  return catalog.teams.map((team) => {
    const teamOption: CascaderOption = { value: team.id, label: team.name };
    if (level === 'team') return teamOption;

    const projects = team.projects.map((project) => {
      const projectOption: CascaderOption = {
        value: project.id,
        label: project.path ? `${project.name} · ${project.path}` : project.name,
      };
      if (level === 'project') return projectOption;

      const sectors = project.sectors.map((sector) =>
        expandableOption(
          { value: sector.id, label: sector.name },
          sector.images.map((image) => ({ value: image.id, label: image.name })),
        ),
      );
      return expandableOption(projectOption, sectors);
    });
    return expandableOption(teamOption, projects);
  });
}

/**
 * 非目标层级只能展开，不能作为叶子被选中；没有下级时直接禁用。
 */
function expandableOption(option: CascaderOption, children: CascaderOption[]): CascaderOption {
  return children.length > 0 ? { ...option, children } : { ...option, disabled: true };
}

function projectHasImage(project: CatalogProject, imageId: string | undefined): boolean {
  return project.sectors.some((sector) => sector.images.some((image) => image.id === imageId));
}

export function resolveTargetPath(
  catalog: Catalog,
  target: Target,
  level: SelectLevel,
): string[] | null {
  // 页面 URL 带 team_id，直接按 id 取；外部链接可能只有 pid/image_id，才回查目录
  const team =
    (target.teamId ? catalog.teams.find((item) => item.id === target.teamId) : undefined) ??
    catalog.teams.find((item) => item.projects.some((p) => p.id === target.projectId)) ??
    catalog.teams.find((item) => item.projects.some((p) => projectHasImage(p, target.imageId)));
  if (!team) return null;
  if (level === 'team') return [team.id];

  const project =
    (target.projectId ? team.projects.find((item) => item.id === target.projectId) : undefined) ??
    team.projects.find((item) => projectHasImage(item, target.imageId));
  if (!project) return null;
  if (level === 'project') return [team.id, project.id];

  const imageId = target.imageId;
  if (!imageId) return null;
  const sector = project.sectors.find((item) => item.images.some((image) => image.id === imageId));
  if (!sector) return null;
  return [team.id, project.id, sector.id, imageId];
}
