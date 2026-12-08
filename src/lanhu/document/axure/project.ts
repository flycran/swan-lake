import type { AxureAssetEntry } from './model';

/** 工程 mapping 里单个页面的资源入口 */
export interface AxurePageEntry {
  mapping_md5: string;
  html?: AxureAssetEntry;
  dataJs?: AxureAssetEntry;
}

/** 工程 mapping：页面资源入口 + 目录树 */
export interface AxureProjectMapping {
  pages: Record<string, AxurePageEntry>;
}

export interface AxureSitemapNode {
  id?: string;
  pageName?: string;
  url?: string;
  type?: string;
  children?: AxureSitemapNode[];
}

/** 目录树扁平化后的页面；只保留能打开的页面（文件夹没有 url） */
export interface AxurePageRef {
  /** 页面文件名，如 "发现-推荐.html" */
  file: string;
  /** 页面名 */
  name: string;
  /** 从根到父级的分组名 */
  path: string[];
  depth: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 收窄工程 mapping，只校验取页面所需的最小形状 */
export function parseProjectMapping(value: unknown): {
  mapping: AxureProjectMapping;
  rootNodes: AxureSitemapNode[];
} {
  if (!isRecord(value)) throw new Error('工程 mapping 无效：不是对象');
  if (!isRecord(value.pages)) throw new Error('工程 mapping 无效：缺少 pages');
  const sitemap = isRecord(value.sitemap) ? value.sitemap : {};
  const rootNodes = Array.isArray(sitemap.rootNodes)
    ? (sitemap.rootNodes as AxureSitemapNode[])
    : [];
  if (rootNodes.length === 0) throw new Error('工程 mapping 无效：目录为空');
  return { mapping: value as unknown as AxureProjectMapping, rootNodes };
}

/** 按目录顺序扁平化页面 */
export function listPages(rootNodes: AxureSitemapNode[]): AxurePageRef[] {
  const pages: AxurePageRef[] = [];

  const walk = (nodes: AxureSitemapNode[], path: string[], depth: number) => {
    for (const node of nodes) {
      const name = node.pageName ?? node.url ?? '';
      if (node.url) {
        pages.push({ file: node.url, name, path, depth });
      }
      if (node.children?.length) {
        walk(node.children, [...path, name], depth + 1);
      }
    }
  };

  walk(rootNodes, [], 0);
  return pages;
}
