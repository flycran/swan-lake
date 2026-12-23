/**
 * 蓝湖图片有防盗链，http(s) 地址统一走本地 /api/image 代理补 Referer；
 * 其它地址原样返回，交给调用方按普通资源处理。
 */
export function imageProxyUrl(url: string): string {
  if (!/^https?:\/\//i.test(url)) return url;
  return `/api/image?url=${encodeURIComponent(url)}`;
}
