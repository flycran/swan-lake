import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { listProductDocumentsOptions } from '../../api/@tanstack/react-query.gen';
import { read } from '../../lanhu/api/query-client';
import { toolWrap } from '../../tool-result';
import { paginateSlice } from '../../utils';
import {
  limit,
  no_cache,
  offset,
  project_id,
  search,
  team_id_required,
  text_offset,
} from '../../utils/schema';
import listProductDocumentsDescription from './listProductDocuments.md' with { type: 'text' };

const inputSchema = z.object({
  team_id: team_id_required,
  project_id,
  limit,
  offset,
  search,
  text_offset,
  no_cache,
});

export type listProductDocumentsParams = z.output<typeof inputSchema>;

function toIso(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? value : time.toISOString();
}

export function listProductDocumentsTool(server: McpServer) {
  server.registerTool(
    'listProductDocuments',
    {
      title: 'listProductDocuments',
      description: listProductDocumentsDescription,
      inputSchema,
    },
    toolWrap(async ({ team_id, project_id, limit, offset, search }) => {
      const body = await read(listProductDocumentsOptions({ query: { team_id, project_id } }));
      const documents = body.result.resources;
      const matched = search ? documents.filter((doc) => doc.name.includes(search)) : documents;

      return {
        total: matched.length,
        documents: paginateSlice(matched, limit, offset).map((doc) => ({
          doc_id: doc.id,
          name: doc.name,
          type: doc.type,
          update_time: toIso(doc.update_time),
        })),
      };
    }),
  );
}
