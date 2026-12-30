import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { searchTeamUsersOptions } from '../../api/@tanstack/react-query.gen';
import { read } from '../../lanhu/api/query-client';
import { toolWrap } from '../../tool-result';
import { no_cache, team_id_required } from '../../utils/schema';
import searchTeamUsersDescription from './searchTeamUsers.md' with { type: 'text' };

const inputSchema = z.object({
  team_id: team_id_required,
  keyword: z
    .string()
    .optional()
    .describe('搜索关键词（用户昵称或团队昵称）；省略或空字符串时返回默认成员列表'),
  limit: z.number().int().min(1).max(50).default(20).describe('最多返回多少条，默认 20'),
  no_cache,
});

export type searchTeamUsersParams = z.output<typeof inputSchema>;

export function searchTeamUsersTool(server: McpServer) {
  server.registerTool(
    'searchTeamUsers',
    {
      title: 'searchTeamUsers',
      description: searchTeamUsersDescription,
      inputSchema,
    },
    toolWrap(async ({ team_id, keyword, limit }) => {
      const result = (
        await read(
          searchTeamUsersOptions({ query: { team_id, keyword, page_num: 1, page_size: limit } }),
        )
      ).result;

      return {
        total: result.total,
        users: result.records.map((user) => ({
          user_id: user.user_id,
          username: user.username,
          nickname: user.nickname,
        })),
      };
    }),
  );
}
