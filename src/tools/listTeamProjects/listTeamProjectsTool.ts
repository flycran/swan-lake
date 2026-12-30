import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { listTeamProjectsOptions } from '../../api/@tanstack/react-query.gen';
import { read } from '../../lanhu/api/query-client';
import { toolWrap } from '../../tool-result';
import { paginateSlice } from '../../utils';
import { limit, no_cache, offset, search, team_id_required, text_offset } from '../../utils/schema';
import listTeamProjectsDescription from './listTeamProjects.md' with { type: 'text' };

const parent_id = z
  .number()
  .int()
  .min(0)
  .default(0)
  .describe(
    '父文件夹的数字工作台条目 id；顶层为 0，传 listTeamProjects 返回项的 id 可查看子文件夹内容',
  );

const inputSchema = z.object({
  team_id: team_id_required,
  parent_id,
  limit,
  offset,
  search,
  text_offset,
  no_cache,
});

export type listTeamProjectsParams = z.output<typeof inputSchema>;

export function listTeamProjectsTool(server: McpServer) {
  server.registerTool(
    'listTeamProjects',
    {
      description: listTeamProjectsDescription,
      inputSchema,
    },
    toolWrap(async ({ team_id, parent_id, limit, offset, search }) => {
      const files = (
        await read(listTeamProjectsOptions({ body: { tenantId: team_id, parentId: parent_id } }))
      ).data;
      const matched = search ? files.filter((e) => e.sourceName.includes(search)) : files;

      return {
        total: matched.length,
        projects: paginateSlice(matched, limit, offset).map((e) => ({
          id: e.id,
          name: e.sourceName,
          type: e.sourceType,
          ...(e.sourceType === 'dc_prj' ? { project_id: e.sourceId } : { source_id: e.sourceId }),
          parent_id: e.parentId ?? 0,
          update_time: e.updateTime,
        })),
      };
    }),
  );
}
