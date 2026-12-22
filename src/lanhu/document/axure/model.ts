/**
 * Axure 页面 mapping（工程 mapping 的 `pages[filename]`）。
 *
 * 这是蓝湖改写后的页面资源清单：一个页面需要的 html / data.js / 样式 / 脚本 / 图片
 * 全部按 `原始相对路径 → sign_md5` 列在这里，`sign_md5` 直接拼在资源 CDN 根后面。
 * 结构属于蓝湖私有约定，字段名不要改。
 */

/** 单条资源；路径就是所在对象的键 */
export interface AxureAssetEntry {
  sign_md5: string;
}

/** 带显式路径的单文件资源 */
export interface AxureSourceEntry {
  src: string;
  sign_md5: string;
}

export interface AxurePageMapping {
  /** 页面文件名，如 "发现-推荐.html" */
  url: string;
  styles?: Record<string, AxureAssetEntry>;
  scripts?: Record<string, AxureAssetEntry>;
  images?: Record<string, AxureAssetEntry>;
  html?: AxureSourceEntry;
  dataJs?: AxureSourceEntry;
}
