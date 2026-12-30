/**
 * 预览页使用的工作台目录：团队 → 项目（文件夹展平）→ 分组 → 设计图。
 */
import type { TeamSummary } from '../../api';
import {
  listProjectImagesOptions,
  listProjectSectorsOptions,
  listTeamProjectsOptions,
  listUserTeamsOptions,
} from '../../api/@tanstack/react-query.gen';
import { read } from '../api/query-client';
import type { Catalog, CatalogProject, CatalogSector, CatalogTeam } from './types';

const UNGROUPED_SECTOR_ID = '__ungrouped__';
const UNGROUPED_SECTOR_NAME = '未分组';

/** 读取目录。 */
export async function loadCatalog(): Promise<Catalog> {
  const teams = (await read(listUserTeamsOptions({ query: { need_open_related: 'true' } }))).result;
  return { teams: await Promise.all(teams.map(loadTeam)) };
}

async function loadTeam(team: TeamSummary): Promise<CatalogTeam> {
  const seeds = await collectProjects(team.id, 0, '');
  const projects = await Promise.all(
    seeds.map(
      async (project): Promise<CatalogProject> => ({
        ...project,
        sectors: await loadProjectSectors(project.id),
      }),
    ),
  );
  return { id: team.id, name: team.name, projects };
}

interface ProjectSeed {
  id: string;
  name: string;
  path?: string;
}

/** 工作台是文件夹树，选择器只关心项目，因此把文件夹拍平进 path */
async function collectProjects(
  teamId: string,
  parentId: number,
  folderPath: string,
): Promise<ProjectSeed[]> {
  const files = (await read(listTeamProjectsOptions({ body: { tenantId: teamId, parentId } })))
    .data;
  const projects: ProjectSeed[] = [];
  for (const file of files) {
    if (file.sourceType === 'dc_prj') {
      projects.push({ id: file.sourceId, name: file.sourceName, path: folderPath || undefined });
      continue;
    }
    if (file.sourceType === 'folder') {
      const childPath = folderPath ? `${folderPath} / ${file.sourceName}` : file.sourceName;
      projects.push(...(await collectProjects(teamId, file.id, childPath)));
    }
  }
  return projects;
}

/** 读取项目的设计图并按蓝湖分组归类；不在任何分组里的归入“未分组” */
async function loadProjectSectors(projectId: string): Promise<CatalogSector[]> {
  const [imagesBody, sectorsBody] = await Promise.all([
    read(listProjectImagesOptions({ query: { project_id: projectId, dds_status: '1' } })),
    read(listProjectSectorsOptions({ query: { project_id: projectId } })),
  ]);

  const images = imagesBody.data.images
    .filter((image) => image.type !== 'card' && image.sub_type !== 'card_link')
    .map((image) => ({ id: image.id, name: image.name }));
  const sectors = sectorsBody.data.sectors;

  const sectorIdByImageId = new Map<string, string>();
  for (const sector of sectors) {
    for (const imageId of sector.images) {
      if (!sectorIdByImageId.has(imageId)) sectorIdByImageId.set(imageId, sector.id);
    }
  }

  const groups = new Map<string, CatalogSector>();
  for (const sector of sectors) {
    groups.set(sector.id, { id: sector.id, name: sector.name, images: [] });
  }
  const ungrouped: CatalogSector = {
    id: UNGROUPED_SECTOR_ID,
    name: UNGROUPED_SECTOR_NAME,
    images: [],
  };
  for (const image of images) {
    const sectorId = sectorIdByImageId.get(image.id);
    const group = (sectorId ? groups.get(sectorId) : undefined) ?? ungrouped;
    group.images.push(image);
  }

  return [...groups.values(), ungrouped].filter((group) => group.images.length > 0);
}
