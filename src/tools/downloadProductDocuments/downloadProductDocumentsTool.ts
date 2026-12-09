import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { downloadSourceFile } from '../../lanhu/document/file';
import { loadProductDocument } from '../../lanhu/document/meta';
import { documentStoreDir } from '../../lanhu/document/store';
import { ToolResult, toolWrap } from '../../tool-result';
import { doc_ids, project_id } from '../../utils/schema';
import downloadProductDocumentsDescription from './downloadProductDocuments.md' with {
  type: 'text',
};

const inputSchema = z.object({
  project_id,
  doc_ids,
});

export type downloadProductDocumentsParams = z.output<typeof inputSchema>;

export function downloadProductDocumentsTool(server: McpServer) {
  server.registerTool(
    'downloadProductDocuments',
    {
      title: 'downloadProductDocuments（实验性）',
      description: downloadProductDocumentsDescription,
      inputSchema,
      _meta: { 'swan-lake/experimental': true },
    },
    toolWrap(async ({ project_id, doc_ids }) => {
      const storeDir = documentStoreDir();

      for (const docId of doc_ids) {
        try {
          const meta = await loadProductDocument(project_id, docId);
          if (meta.type === 'axure') throw new Error('Axure 文档请使用 getProductDocumentPages');
          if (!meta.sourceUrl) throw new Error('文档缺少源文件地址');

          const result = await downloadSourceFile(
            {
              docId,
              name: meta.name,
              type: meta.type,
              version: meta.version,
              url: meta.sourceUrl,
            },
            { storeDir },
          );

          ToolResult.text(`${meta.name}（${meta.type}）\n${result.path}`);
        } catch (error) {
          ToolResult.notice(
            `${docId} 下载失败：${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }),
  );
}
