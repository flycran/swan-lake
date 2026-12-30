import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { listUserTeamsOptions } from '../../api/@tanstack/react-query.gen';
import { read } from '../../lanhu/api/query-client';
import { toolWrap } from '../../tool-result';
import { paginateSlice } from '../../utils';
import { limit, no_cache, offset, search, text_offset } from '../../utils/schema';
import listTeamsDescription from './listTeams.md' with { type: 'text' };

const inputSchema = z.object({
  limit,
  offset,
  search,
  text_offset,
  no_cache,
});

export type listTeamsParams = z.output<typeof inputSchema>;

export function listTeamsTool(server: McpServer) {
  server.registerTool(
    'listTeams',
    {
      description: listTeamsDescription,
      inputSchema,
    },
    toolWrap(async ({ limit, offset, search }) => {
      const teams = (await read(listUserTeamsOptions({ query: { need_open_related: 'true' } })))
        .result;
      const matched = search ? teams.filter((e) => e.name.includes(search)) : teams;

      return {
        total: matched.length,
        teams: paginateSlice(matched, limit, offset).map((e) => ({
          id: e.id,
          name: e.name,
        })),
      };
    }),
  );
}
