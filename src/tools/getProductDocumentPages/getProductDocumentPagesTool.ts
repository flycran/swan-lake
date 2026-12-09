import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { loadAxurePage, loadAxureProject } from '../../lanhu/document/axure/load';
import { renderDocumentPages } from '../../lanhu/document/browser/render';
import { documentStoreDir } from '../../lanhu/document/store';
import { ToolResult, toolWrap } from '../../tool-result';
import { writeTempAsset } from '../../utils/assetOutput';
import { doc_id, project_id, with_screenshots } from '../../utils/schema';
import getProductDocumentPagesDescription from './getProductDocumentPages.md' with { type: 'text' };

/** 单次最多截图的页数，避免一次调用渲染过多页面 */
const MAX_SCREENSHOT_PAGES = 20;

const inputSchema = z.object({
  project_id,
  doc_id,
  screenshots: with_screenshots,
});

export type getProductDocumentPagesParams = z.output<typeof inputSchema>;

export function getProductDocumentPagesTool(server: McpServer) {
  server.registerTool(
    'getProductDocumentPages',
    {
      title: 'getProductDocumentPages（实验性）',
      description: getProductDocumentPagesDescription,
      inputSchema,
      _meta: { 'swan-lake/experimental': true },
    },
    toolWrap(async ({ project_id, doc_id, screenshots }) => {
      const project = await loadAxureProject(project_id, doc_id);
      const pages = project.pages;

      if (!screenshots) {
        return {
          document: { doc_id, name: project.meta.name, version: project.meta.version },
          total: pages.length,
          pages,
        };
      }

      if (pages.length > MAX_SCREENSHOT_PAGES) {
        ToolResult.notice(
          `共 ${pages.length} 页，超过 ${MAX_SCREENSHOT_PAGES} 页上限，仅截取前 ${MAX_SCREENSHOT_PAGES} 页`,
        );
      }
      const storeDir = documentStoreDir();
      const targets = pages.slice(0, MAX_SCREENSHOT_PAGES);
      const loaded: { ref: (typeof targets)[number]; index: Map<string, string> }[] = [];
      for (const ref of targets) {
        const { index } = await loadAxurePage(project, ref.file, storeDir);
        loaded.push({ ref, index });
      }

      const rendered = await renderDocumentPages({
        docId: doc_id,
        storeDir,
        pages: loaded.map((item) => ({ entry: item.ref.file, index: item.index })),
        screenshot: true,
      });

      const screenshotPaths = new Map<string, string>();
      for (const [index, result] of rendered.entries()) {
        const shot = result.screenshots[0];
        if (!shot) continue;
        const name = `doc-${doc_id}-p${index + 1}.png`;
        screenshotPaths.set(
          result.entry,
          await writeTempAsset(name, { data: shot, mimeType: 'image/png' }),
        );
      }

      return {
        document: { doc_id, name: project.meta.name, version: project.meta.version },
        total: pages.length,
        pages: pages.map((page) => ({ ...page, screenshot: screenshotPaths.get(page.file) })),
      };
    }),
  );
}
