import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { deleteImageComment } from '../../api';
import { toolWrap } from '../../tool-result';
import { unwrap } from '../../utils/request-result-helpers';
import { image_id_required, project_id } from '../../utils/schema';
import deleteImageCommentDescription from './deleteImageComment.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  image_id: image_id_required,
  comment_id: z.string().min(1).describe('要删除的评论或回复 id（来自 getDesignVdom 输出）'),
});

export type deleteImageCommentParams = z.output<typeof inputSchema>;

export function deleteImageCommentTool(server: McpServer) {
  server.registerTool(
    'deleteImageComment',
    {
      title: 'deleteImageComment',
      description: deleteImageCommentDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, image_id, comment_id }) => {
      unwrap(
        await deleteImageComment({
          query: { comment_id, image_id, project_id, update_time: 1 },
        }),
      );
      return { deleted: true, comment_id };
    }),
  );
}
