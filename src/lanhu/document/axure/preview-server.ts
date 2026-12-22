import { readFile, stat } from 'node:fs/promises';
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

function safeCachePath(cacheDir: string, signMd5: string): string {
  if (!signMd5 || signMd5.includes('/') || signMd5.includes('\\')) {
    throw new Error(`非法 sign_md5：${signMd5}`);
  }
  return path.join(cacheDir, signMd5);
}

export interface AxurePreviewServerOptions {
  mappingPath: string;
  host?: string;
  port?: number;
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
  const mappingPath = path.resolve(options.mappingPath);
  const cacheDir = path.dirname(mappingPath);
  const mapping = JSON.parse(await readFile(mappingPath, 'utf8')) as AxurePageMapping;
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

      const file = safeCachePath(cacheDir, signMd5);
      await stat(file);
      if (htmlSources.has(routeSource) || entrySources.has(routeSource)) {
        response.setHeader('Content-Type', contentTypeOf('x.html'));
        response.end(prepareForRender(await readFile(file, 'utf8')));
        return;
      }

      response.setHeader('Content-Type', contentTypeOf(source));
      response.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
      response.end(await readFile(file));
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
