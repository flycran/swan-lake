import type { AxureSourceEntry } from './model';

/** 工程 mapping 里单个页面的资源入口 */
export interface AxurePageEntry {
  mapping_md5: string;
  html?: AxureSourceEntry;
  dataJs?: AxureSourceEntry;
}

/** 工程 mapping：页面资源入口 + 目录树 */
export interface AxureProjectMapping {
  pages: Record<string, AxurePageEntry>;
  sitemap: {
    rootNodes: AxureSitemapNode[];
  };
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
