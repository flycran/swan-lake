import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { getUserDetailOptions } from '../../api/@tanstack/react-query.gen';
import { read } from '../../lanhu/api/query-client';
import { toolWrap } from '../../tool-result';
import { no_cache, team_id } from '../../utils/schema';
import getCurrentUserDescription from './getCurrentUser.md' with { type: 'text' };

const inputSchema = z.object({
  team_id: team_id.describe(
    '可选；传了返回该团队内的团队昵称（@ 提及时优先用它作显示名），不传时与 name 相同',
  ),
  no_cache,
});

export type getCurrentUserParams = z.output<typeof inputSchema>;

export function getCurrentUserTool(server: McpServer) {
  server.registerTool(
    'getCurrentUser',
    {
      title: 'getCurrentUser',
      description: getCurrentUserDescription,
      inputSchema,
    },
    toolWrap(async ({ team_id }) => {
      const user = (await read(getUserDetailOptions({ query: { team_id } }))).result;
      return {
        name: user.name,
        nickname: user.nickname,
      };
    }),
  );
}
