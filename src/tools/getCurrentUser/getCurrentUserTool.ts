import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { getUserDetail } from '../../api';
import { toolWrap } from '../../tool-result';
import { unwrap } from '../../utils/request-result-helpers';
import { no_cache, team_id } from '../../utils/schema';
import getCurrentUserDescription from './getCurrentUser.md' with { type: 'text' };

const inputSchema = z.object({
  team_id: team_id.describe('可选；传了返回团队内昵称（@ 提及时的显示名），不传时昵称等于 name'),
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
      const user = unwrap(await getUserDetail({ query: { team_id } })).result;
      return {
        name: user.name,
        nickname: user.nickname,
      };
    }),
  );
}
