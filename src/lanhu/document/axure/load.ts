import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isSuccessResult } from '../../../utils/request-result-helpers';
import { fetchAxureMapping, fetchAxurePageMapping } from '../../api/fetch';
import { loadProductDocument, type ProductDocumentMeta } from '../meta';
import { buildAssetIndex, downloadPageAssets } from './download';
import type { AxurePageMapping } from './model';
import { type AxurePageRef, type AxureProjectMapping, listPages } from './project';

export interface LoadedAxureProject {
  meta: ProductDocumentMeta;
  mapping: AxureProjectMapping;
  pages: AxurePageRef[];
}

/** 读取 Axure 文档的工程 mapping 与页面目录 */
export async function loadAxureProject(
  projectId: string,
  docId: string,
): Promise<LoadedAxureProject> {
  const meta = await loadProductDocument(projectId, docId);
  if (meta.type !== 'axure') throw new Error(`文档类型为 ${meta.type || '未知'}，不是 Axure`);
  if (!meta.mappingUrl) throw new Error('文档缺少工程 mapping 地址');

  const res = await fetchAxureMapping(meta.mappingUrl);
  if (!isSuccessResult(res)) throw new Error(`拉取工程 mapping 失败：${String(res.error)}`);

  const mapping = res.data;
  return { meta, mapping, pages: listPages(mapping.sitemap.rootNodes) };
}

export interface LoadedAxurePage {
  page: AxurePageMapping;
  /** src → sign_md5 */
  index: Map<string, string>;
  /** 无法下载或不符合 mapping 形状的资源 */
  resourceIssues: string[];
  /** 页面 mapping JSON 缓存路径，可直接交给 axure-server 启动预览 */
  mappingPath: string;
}

function mappingCachePath(storeDir: string, mappingMd5: string): string {
  if (mappingMd5.includes('/') || mappingMd5.includes('\\')) {
    throw new Error(`非法 mapping_md5：${mappingMd5}`);
  }
  return path.join(storeDir, mappingMd5.endsWith('.json') ? mappingMd5 : `${mappingMd5}.json`);
}

/** 读取单页 mapping 并把该页资源下载到本地 */
export async function loadAxurePage(
  project: LoadedAxureProject,
  file: string,
  storeDir: string,
): Promise<LoadedAxurePage> {
  const entry = project.mapping.pages[file];
  if (!entry) throw new Error(`页面不存在：${file}`);

  const res = await fetchAxurePageMapping(entry.mapping_md5);
  if (!isSuccessResult(res)) throw new Error(`拉取页面 mapping 失败：${String(res.error)}`);

  const page = res.data;
  const mappingPath = mappingCachePath(storeDir, entry.mapping_md5);
  await mkdir(storeDir, { recursive: true });
  await writeFile(mappingPath, JSON.stringify(page));
  const stats = await downloadPageAssets(page, { destDir: storeDir });
  return {
    page,
    index: buildAssetIndex(page),
    resourceIssues: [...stats.invalid, ...stats.failed.map(({ src, error }) => `${src}：${error}`)],
    mappingPath,
  };
}
