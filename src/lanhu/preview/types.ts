/**
 * 预览页选择器的公共数据模型。
 *
 * 这些类型同时被浏览器端组件（TargetSelector.tsx）与服务端目录加载（catalog.ts）使用，
 * 因此保持零依赖，避免把服务端 SDK 带进浏览器 bundle。
 */

/** 选择器需要选到的层级 */
export type SelectLevel = 'team' | 'project' | 'image';

/** 选择器产出的目标；层级越浅，后面的字段越可能缺省 */
export interface Target {
  teamId?: string;
  projectId?: string;
  imageId?: string;
}

export interface CatalogImage {
  id: string;
  name: string;
}

export interface CatalogSector {
  id: string;
  name: string;
  images: CatalogImage[];
}

export interface CatalogProject {
  /** 蓝湖 project_id */
  id: string;
  name: string;
  /** 所在文件夹路径，便于区分同名项目 */
  path?: string;
  sectors: CatalogSector[];
}

export interface CatalogTeam {
  id: string;
  name: string;
  projects: CatalogProject[];
}

export interface Catalog {
  teams: CatalogTeam[];
}
