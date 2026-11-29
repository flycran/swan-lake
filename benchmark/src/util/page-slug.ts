/** 页面路径或 id 转文件名，避免斜杠与特殊字符进入文件系统 */
export function pageSlug(path: string): string {
  const trimmed = path.replace(/^\/+|\/+$/g, '');
  return trimmed === '' ? 'root' : trimmed.replace(/[^a-zA-Z0-9._-]+/g, '-');
}
