/**
 * Axure 页面 mapping（工程 mapping 的 `pages[filename]`）。
 *
 * 这是蓝湖改写后的页面资源清单：一个页面需要的 html / data.js / 样式 / 脚本 / 图片
 * 全部按 `原始相对路径 → sign_md5` 列在这里，`sign_md5` 直接拼在资源 CDN 根后面。
 * 结构属于蓝湖私有约定，字段名不要改。
 */

/** 单条资源：`src` 缺省时用所在对象的键作为路径 */
export interface AxureAssetEntry {
  src?: string;
  sign_md5: string;
}

export interface AxurePageMapping {
  /** 页面文件名，如 "发现-推荐.html" */
  url: string;
  styles?: Record<string, AxureAssetEntry>;
  scripts?: Record<string, AxureAssetEntry>;
  images?: Record<string, AxureAssetEntry>;
  html?: AxureAssetEntry;
  dataJs?: AxureAssetEntry;
}

const GROUPS = ['styles', 'scripts', 'images'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertEntry(value: unknown, where: string): asserts value is AxureAssetEntry {
  if (!isRecord(value) || typeof value.sign_md5 !== 'string' || !value.sign_md5) {
    throw new Error(`Axure 页面 mapping 无效：${where} 缺少 sign_md5`);
  }
  if (value.src !== undefined && typeof value.src !== 'string') {
    throw new Error(`Axure 页面 mapping 无效：${where}.src 不是字符串`);
  }
}

/**
 * 把上游返回收窄成 `AxurePageMapping`。
 *
 * 上游没有公开契约，这里只校验「取不到就算坏」的最小形状，其余字段原样保留。
 */
export function parseAxurePageMapping(value: unknown): AxurePageMapping {
  if (!isRecord(value)) throw new Error('Axure 页面 mapping 无效：不是对象');
  if (typeof value.url !== 'string' || !value.url) {
    throw new Error('Axure 页面 mapping 无效：缺少 url');
  }

  let assetCount = 0;
  for (const group of GROUPS) {
    const entries = value[group];
    if (entries === undefined) continue;
    if (!isRecord(entries)) throw new Error(`Axure 页面 mapping 无效：${group} 不是对象`);
    for (const [key, entry] of Object.entries(entries)) {
      assertEntry(entry, `${group}["${key}"]`);
      assetCount++;
    }
  }
  for (const single of ['html', 'dataJs'] as const) {
    const entry = value[single];
    if (entry === undefined) continue;
    assertEntry(entry, single);
    assetCount++;
  }

  if (assetCount === 0) throw new Error('Axure 页面 mapping 无效：没有任何资源');
  return value as unknown as AxurePageMapping;
}
