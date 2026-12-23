/**
 * 请求 preview 的 JSON 接口。
 *
 * 非 2xx 时优先使用响应体里的 `message`，与各预览路由的错误格式保持一致。
 */
export async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  const body = (await response.json()) as T & { message?: string };
  if (!response.ok) throw new Error(body.message ?? response.statusText);
  return body;
}
