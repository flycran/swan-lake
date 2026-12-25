import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { downloadSourceFile } from '../../lanhu/document/file';
import { loadProductDocument } from '../../lanhu/document/meta';
import { ToolResult, toolWrap } from '../../tool-result';
import { doc_ids, no_cache, project_id } from '../../utils/schema';
import downloadProductDocumentsDescription from './downloadProductDocuments.md' with {
  type: 'text',
};

const inputSchema = z.object({
  project_id,
  doc_ids,
  no_cache,
});

export type downloadProductDocumentsParams = z.output<typeof inputSchema>;

export function downloadProductDocumentsTool(server: McpServer) {
  server.registerTool(
    'downloadProductDocuments',
    {
      title: 'downloadProductDocuments',
      description: downloadProductDocumentsDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, doc_ids }) => {
      for (const docId of doc_ids) {
        try {
          const meta = await loadProductDocument(project_id, docId);
          if (meta.type === 'axure') throw new Error('Axure 文档请使用 getProductDocumentPages');
          if (!meta.type) throw new Error('文档缺少类型');
          if (!meta.sourceUrl) throw new Error('文档缺少源文件地址');

          const result = await downloadSourceFile({
            type: meta.type,
            url: meta.sourceUrl,
          });
          const filePath = await ToolResult.file(result.data, result.mimeType);

          const title = meta.name ? `${meta.name}（${meta.type}）` : `${docId}（${meta.type}）`;
          ToolResult.text(`${title}\n${filePath}`);
        } catch (error) {
          ToolResult.notice(
            `${docId} 下载失败：${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }),
  );
}
