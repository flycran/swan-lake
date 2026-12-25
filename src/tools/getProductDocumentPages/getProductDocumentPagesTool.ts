import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { loadAxurePage, loadAxureProject } from '../../lanhu/document/axure/load';
import { renderDocumentPages } from '../../lanhu/document/browser/render';
import { documentStoreDir } from '../../lanhu/document/store';
import { ToolResult, toolWrap } from '../../tool-result';
import { doc_id, no_cache, project_id, with_screenshots } from '../../utils/schema';
import getProductDocumentPagesDescription from './getProductDocumentPages.md' with { type: 'text' };

/** 单次最多截图的页数，避免一次调用渲染过多页面 */
const MAX_SCREENSHOT_PAGES = 20;

const inputSchema = z.object({
  project_id,
  doc_id,
  screenshots: with_screenshots,
  no_cache,
});

export type getProductDocumentPagesParams = z.output<typeof inputSchema>;

export function getProductDocumentPagesTool(server: McpServer) {
  server.registerTool(
    'getProductDocumentPages',
    {
      title: 'getProductDocumentPages',
      description: getProductDocumentPagesDescription,
      inputSchema,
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
      const resourceIssues: string[] = [];
      for (const ref of targets) {
        const page = await loadAxurePage(project, ref.file, storeDir);
        resourceIssues.push(...page.resourceIssues.map((issue) => `${ref.file}：${issue}`));
        loaded.push({ ref, index: page.index });
      }
      for (const issue of resourceIssues) {
        ToolResult.notice(issue);
      }

      const rendered = await renderDocumentPages({
        docId: doc_id,
        storeDir,
        pages: loaded.map((item) => ({ entry: item.ref.file, index: item.index })),
        screenshot: true,
      });

      const screenshotPaths = new Map<string, string>();
      for (const result of rendered) {
        const shot = result.screenshots[0];
        if (!shot) {
          const diagnostics = result.diagnostics.slice(0, 3).join('；');
          ToolResult.notice(
            `页面 ${result.entry} 截图失败${diagnostics ? `：${diagnostics}` : ''}`,
          );
          continue;
        }
        screenshotPaths.set(result.entry, await ToolResult.file(shot, 'image/png'));
      }

      return {
        document: { doc_id, name: project.meta.name, version: project.meta.version },
        total: pages.length,
        pages: pages.map((page) => ({ ...page, screenshot: screenshotPaths.get(page.file) })),
      };
    }),
  );
}
