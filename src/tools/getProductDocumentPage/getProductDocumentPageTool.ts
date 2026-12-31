import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { loadAxurePage, loadAxureProject } from '../../lanhu/document/axure/load';
import { buildPageHtml, styleSources } from '../../lanhu/document/axure/vdom';
import { renderDocumentPage } from '../../lanhu/document/browser/render';
import { documentFileLocation, documentStoreDir } from '../../lanhu/document/store';
import { ToolResult, toolWrap } from '../../tool-result';
import { BrowserMissingError } from '../../utils/browser';
import { doc_id, no_cache, output, page_file, project_id, textOutput } from '../../utils/schema';
import getProductDocumentPageDescription from './getProductDocumentPage.md' with { type: 'text' };

export const page_format = z
  .enum(['screenshot', 'html', 'preview'])
  .default('screenshot')
  .describe(
    '页面返回格式：preview 返回页面 mapping 地址（stdio 是本地路径，HTTP 是下载 URL），可用于 axure-server 启动交互预览；screenshot 渲染整页截图；html 返回样式内联后的页面 HTML，不需要浏览器',
  );

const inputSchema = z.object({
  project_id,
  doc_id,
  page: page_file,
  format: page_format,
  output,
  textOutput,
  no_cache,
});

export type getProductDocumentPageParams = z.output<typeof inputSchema>;

export function getProductDocumentPageTool(server: McpServer) {
  server.registerTool(
    'getProductDocumentPage',
    {
      title: 'getProductDocumentPage',
      description: getProductDocumentPageDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, doc_id, page, format, output, textOutput }) => {
      const project = await loadAxureProject(project_id, doc_id);
      if (!project.pages.some((item) => item.file === page)) {
        throw new Error(`页面不存在：${page}`);
      }

      const storeDir = documentStoreDir();
      const loaded = await loadAxurePage(project, page, storeDir);
      for (const issue of loaded.resourceIssues) {
        ToolResult.notice(issue);
      }

      if (format === 'preview') {
        ToolResult.text(documentFileLocation(loaded.mappingPath));
        return;
      }

      if (format === 'html') {
        const htmlKey = loaded.page.html?.src;
        if (!htmlKey) throw Error('找不到html入口');
        const htmlMd5 = loaded.index.get(htmlKey);
        if (!htmlMd5) throw new Error('页面缺少 HTML 地址');

        const html = await readFile(path.join(storeDir, htmlMd5), 'utf8');
        const styles: string[] = [];
        for (const source of styleSources(loaded.page)) {
          const md5 = loaded.index.get(source);
          if (!md5) continue;
          styles.push(await readFile(path.join(storeDir, md5), 'utf8'));
        }
        const pageHtml = buildPageHtml(html, {
          index: loaded.index,
          styles,
        });
        if (textOutput === 'file') {
          const filePath = await ToolResult.file(
            new TextEncoder().encode(pageHtml),
            'text/html',
            false,
          );
          ToolResult.text(filePath);
          return;
        }
        if (textOutput === 'resource') {
          ToolResult.resource(new TextEncoder().encode(pageHtml), 'text/html');
          return;
        }
        ToolResult.code(pageHtml, 'html');
        return;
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
            `${error.message}\n\n可以改用 format="html" 读取页面内容；需要截图时按上面的方式安装或指定浏览器。`,
          );
        }
        throw error;
      });
      const screenshot = result.screenshot;
      if (!screenshot) throw new Error('截图失败');

      if (output === 'path') {
        await ToolResult.file(screenshot, 'image/png', true);
        return;
      }
      if (output === 'resource') {
        ToolResult.resource(screenshot, 'image/png');
        return;
      }
      ToolResult.image(screenshot, 'image/png');
    }),
  );
}
