import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import type { AxurePageMapping } from './model';
import { prepareForRender } from './render-input';
import { contentTypeOf, resolveRequestPath } from './route';

export interface AxurePreviewRoutes {
  routes: Map<string, string>;
  htmlSources: Set<string>;
}

export function buildAxurePreviewRoutes(mapping: AxurePageMapping): AxurePreviewRoutes {
  const routes = new Map<string, string>();
  const htmlSources = new Set<string>();

  const add = (src: string, signMd5: string) => {
    routes.set(src.replace(/^\/+/, ''), signMd5);
  };

  if (mapping.url && mapping.html?.sign_md5) {
    add(mapping.url, mapping.html.sign_md5);
    htmlSources.add(mapping.url.replace(/^\/+/, ''));
  }
  if (mapping.html?.src && mapping.html?.sign_md5) {
    add(mapping.html.src, mapping.html.sign_md5);
    htmlSources.add(mapping.html.src.replace(/^\/+/, ''));
  }

  for (const group of [mapping.styles, mapping.scripts, mapping.images] as const) {
    for (const [src, entry] of Object.entries(group ?? {})) add(src, entry.sign_md5);
  }
  if (mapping.dataJs?.src && mapping.dataJs?.sign_md5) {
    add(mapping.dataJs.src, mapping.dataJs.sign_md5);
  }

  return { routes, htmlSources };
}

/** sign_md5 是 md5 存储目录下的文件名，不能携带路径 */
function assertSafeSignMd5(signMd5: string): void {
  if (!signMd5 || signMd5 === '.' || signMd5 === '..' || /[\\/]/.test(signMd5)) {
    throw new Error(`非法 sign_md5：${signMd5}`);
  }
}

/** mapping 的读取来源：本地缓存目录，或 HTTP 模式托管 axure 目录的 mapping URL */
interface AxureMappingSource {
  readMappingText(): Promise<string>;
  readAsset(signMd5: string): Promise<Buffer>;
}

function localMappingSource(mappingPath: string): AxureMappingSource {
  const cacheDir = path.dirname(mappingPath);
  return {
    readMappingText: () => readFile(mappingPath, 'utf8'),
    readAsset: (signMd5) => readFile(path.join(cacheDir, signMd5)),
  };
}

const REMOTE_TIMEOUT_MS = 30_000;

/** 远程请求整体受 timeout 限制：超时要覆盖到响应体读完，避免对端不回包时一直挂住 */
async function withRemoteTimeout<T>(
  url: URL,
  request: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const signal = AbortSignal.timeout(REMOTE_TIMEOUT_MS);
  try {
    return await request(signal);
  } catch (error) {
    if (signal.aborted) {
      throw new Error(`${url} 请求超时（${REMOTE_TIMEOUT_MS / 1000}s）`);
    }
    throw error;
  }
}

/** 远程资源与 mapping 同目录，mapping URL 相对解析即可 */
async function fetchRemote(
  url: URL,
  token: string | undefined,
  signal: AbortSignal,
): Promise<Response> {
  const response = await fetch(url, {
    headers: token ? { authorization: `Bearer ${token}` } : undefined,
    signal,
  });
  if (response.status === 401) {
    throw new Error(`${url} 返回 401：请用环境变量 SWAN_LAKE_TOKEN 提供 token`);
  }
  if (!response.ok) throw new Error(`${url} 返回 ${response.status}`);
  return response;
}

function remoteMappingSource(mappingUrl: URL, token: string | undefined): AxureMappingSource {
  return {
    readMappingText: () =>
      withRemoteTimeout(mappingUrl, async (signal) =>
        (await fetchRemote(mappingUrl, token, signal)).text(),
      ),
    readAsset: (signMd5) => {
      const url = new URL(signMd5, mappingUrl);
      return withRemoteTimeout(url, async (signal) => {
        const response = await fetchRemote(url, token, signal);
        return Buffer.from(await response.arrayBuffer());
      });
    },
  };
}

export interface AxurePreviewServerOptions {
  /** 本地 mapping 文件路径，或 HTTP 模式下 axure 目录里的 mapping URL */
  mapping: string;
  host?: string;
  port?: number;
  /** 访问远程 mapping 与资源的 token，对应服务端的 SWAN_LAKE_TOKEN */
  token?: string;
}

export interface AxurePreviewServer {
  server: Server;
  host: string;
  port: number;
  url: string;
}

export async function startAxurePreviewServer(
  options: AxurePreviewServerOptions,
): Promise<AxurePreviewServer> {
  const mappingSource = /^https?:\/\//i.test(options.mapping)
    ? remoteMappingSource(new URL(options.mapping), options.token)
    : localMappingSource(path.resolve(options.mapping));
  const mapping = JSON.parse(await mappingSource.readMappingText()) as AxurePageMapping;
  const { routes, htmlSources } = buildAxurePreviewRoutes(mapping);
  const host = options.host ?? '127.0.0.1';
  const requestedPort = options.port ?? 0;
  const entrySources = new Set(
    [mapping.url, mapping.html?.src].filter((src): src is string => Boolean(src)),
  );

  const server = createServer(async (request, response) => {
    try {
      const source = resolveRequestPath(new URL(request.url ?? '/', 'http://localhost').pathname);
      const routeSource = source === '' ? (mapping.url ?? mapping.html?.src ?? '') : source;
      const signMd5 = routeSource ? routes.get(routeSource) : undefined;
      if (!signMd5) {
        response.statusCode = 404;
        response.end('Not Found');
        return;
      }

      assertSafeSignMd5(signMd5);
      const asset = await mappingSource.readAsset(signMd5);
      if (htmlSources.has(routeSource) || entrySources.has(routeSource)) {
        response.setHeader('Content-Type', contentTypeOf('x.html'));
        response.end(prepareForRender(asset.toString('utf8')));
        return;
      }

      response.setHeader('Content-Type', contentTypeOf(source));
      response.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
      response.end(asset);
    } catch (error) {
      console.error('[axure preview]', error);
      response.statusCode = 404;
      response.end('Not Found');
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, host, () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : requestedPort;
      const urlHost = host.includes(':') ? `[${host}]` : host;
      resolve({ server, host, port, url: `http://${urlHost}:${port}/` });
    });
  });
}
