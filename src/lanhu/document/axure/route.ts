/**
 * 文档路由：把 `d-<docId>.axure.local/<src>` 映射到本地 md5 存储。
 *
 * 不监听端口：用 Playwright 的 route 拦截实现静态服务。
 * 磁盘不做文档隔离（md5 就是内容），隔离只发生在「路径解析」这一层。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { BrowserContext, Route } from 'playwright-core';
import { prepareForRender } from './render-input';

export const DOC_HOST_SUFFIX = 'axure.local';

/** 文档子域：不同文档的相同 src 也不会互相覆盖 */
export function docHost(docId: string): string {
  return `d-${docId}.${DOC_HOST_SUFFIX}`;
}

/** 文档内某个 src 的访问地址 */
export function docUrl(docId: string, src: string): string {
  const pathname = src
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `http://${docHost(docId)}/${pathname}`;
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

export function contentTypeOf(src: string): string {
  return CONTENT_TYPES[path.extname(src).toLowerCase()] ?? 'application/octet-stream';
}

/** 请求路径 → 索引里的 src；解码后去掉前导斜杠 */
export function resolveRequestPath(pathname: string): string {
  try {
    return decodeURIComponent(pathname).replace(/^\/+/, '');
  } catch {
    return pathname.replace(/^\/+/, '');
  }
}

export interface DocRouteOptions {
  docId: string;
  /** 该文档的 src → sign_md5 */
  index: Map<string, string>;
  /** md5 存储根目录 */
  storeDir: string;
}

/** 处理单个请求：命中就返回文件，找不到或跨域一律 abort */
export function createDocRouteHandler(options: DocRouteOptions) {
  const host = docHost(options.docId);
  return async (route: Route): Promise<void> => {
    const url = new URL(route.request().url());
    if (url.host !== host) return void (await route.abort());

    const src = resolveRequestPath(url.pathname);
    const signMd5 = options.index.get(src);
    if (!signMd5) return void (await route.abort());

    const file = path.join(options.storeDir, signMd5);
    if (src.toLowerCase().endsWith('.html')) {
      const html = await readFile(file, 'utf8');
      return void (await route.fulfill({
        status: 200,
        contentType: CONTENT_TYPES['.html'],
        body: prepareForRender(html),
      }));
    }
    return void (await route.fulfill({ status: 200, path: file, contentType: contentTypeOf(src) }));
  };
}

/** 注册到 context：拦截全部请求，非本文档域直接 abort，保证不发出任何外网请求 */
export async function installDocRoutes(
  context: BrowserContext,
  options: DocRouteOptions,
): Promise<void> {
  const handler = createDocRouteHandler(options);
  await context.route('**/*', (route) => handler(route));
}
