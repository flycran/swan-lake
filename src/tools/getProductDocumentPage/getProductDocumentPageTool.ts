import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { loadAxurePage, loadAxureProject } from '../../lanhu/document/axure/load';
import { buildPageHtml, styleSources } from '../../lanhu/document/axure/vdom';
import { BrowserMissingError } from '../../lanhu/document/browser/launch';
import { renderDocumentPage } from '../../lanhu/document/browser/render';
import { documentStoreDir } from '../../lanhu/document/store';
import { ToolResult, toolWrap } from '../../tool-result';
import { imageContent } from '../../utils/assetOutput';
import { doc_id, page_file, page_output, project_id } from '../../utils/schema';
import getProductDocumentPageDescription from './getProductDocumentPage.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  doc_id,
  page: page_file,
  output: page_output,
});

export type getProductDocumentPageParams = z.output<typeof inputSchema>;

export function getProductDocumentPageTool(server: McpServer) {
  server.registerTool(
    'getProductDocumentPage',
    {
      title: 'getProductDocumentPage（实验性）',
      description: getProductDocumentPageDescription,
      inputSchema,
      _meta: { 'swan-lake/experimental': true },
    },
    toolWrap(async ({ project_id, doc_id, page, output }) => {
      const project = await loadAxureProject(project_id, doc_id);
      if (!project.pages.some((item) => item.file === page)) {
        throw new Error(`页面不存在：${page}`);
      }

      const storeDir = documentStoreDir();
      const loaded = await loadAxurePage(project, page, storeDir);

      if (output === 'html') {
        const htmlKey = loaded.page.html?.src ?? page;
        const htmlMd5 = loaded.index.get(htmlKey);
        if (!htmlMd5) throw new Error('页面缺少 HTML 地址');

        const html = await readFile(path.join(storeDir, htmlMd5), 'utf8');
        const styles: string[] = [];
        for (const source of styleSources(loaded.page)) {
          const md5 = loaded.index.get(source);
          if (!md5) continue;
          styles.push(await readFile(path.join(storeDir, md5), 'utf8'));
        }
        return `\`\`\`html\n${buildPageHtml(html, { index: loaded.index, styles })}\n\`\`\``;
      }

      const result = await renderDocumentPage({
        docId: doc_id,
        index: loaded.index,
        storeDir,
        entry: page,
        headless: true,
        screenshot: true,
      }).catch((error: unknown) => {
        if (error instanceof BrowserMissingError) {
          throw new Error(
            `${error.message}\n\n可以改用 output="html" 读取页面内容；需要截图时按上面的方式安装或指定浏览器。`,
          );
        }
        throw error;
      });
      const screenshot = result.screenshot;
      if (!screenshot) throw new Error('截图失败');

      if (output === 'path') {
        const index = project.pages.findIndex((item) => item.file === page) + 1;
        await ToolResult.fileOld(`doc-${doc_id}-p${index}.png`, {
          data: screenshot,
          mimeType: 'image/png',
        });
        return;
      }
      ToolResult.imageOld(imageContent({ data: screenshot, mimeType: 'image/png' }));
    }),
  );
}
