import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import {
  getProjectMultiInfoOptions,
  listCommentsByResourcesOptions,
  listProjectImagesOptions,
  listProjectSectorsOptions,
} from '../../api/@tanstack/react-query.gen';
import { read } from '../../lanhu/api/query-client';
import { getCurrentUserId, loadProjectUserNames } from '../../lanhu/comment/user';
import { type BoardMapCommentOptions, buildBoardMap } from '../../lanhu/grouping/board-map';
import { toolWrap } from '../../tool-result';
import { no_cache, project_id, search, text_offset } from '../../utils/schema';
import getProjectBoardMapDescription from './getProjectBoardMap.md' with { type: 'text' };

// 契约没有 all/no-limit 参数；评论用单次无实际上限的 per_page 请求。
const COMMENT_PER_PAGE = Number.MAX_SAFE_INTEGER;

const inputSchema = z.object({
  project_id,
  search,
  image_id: z
    .string()
    .min(1)
    .optional()
    .describe('画板 ID，精确匹配；命中该画板后返回其所在完整分组'),
  group: z
    .string()
    .regex(/^G\d+$/i, '组编号应形如 G1')
    .optional()
    .describe('全量分组编号，精确匹配；例如 G1'),
  include_links: z.boolean().default(true).describe('是否返回画板间连线，默认 true'),
  include_annotations: z.boolean().default(true).describe('是否返回画板评论，默认 true'),
  text_offset,
  no_cache,
});

export type getProjectBoardMapParams = z.output<typeof inputSchema>;

/** 读取评论、当前用户与项目成员表；当前用户查询失败直接报错，避免输出未知归属 */
async function loadBoardComments(projectId: string): Promise<BoardMapCommentOptions> {
  const [comments, currentUserId, userNames] = await Promise.all([
    read(
      listCommentsByResourcesOptions({
        body: {
          resources: [
            {
              resource_id: projectId,
              resource_type: 7,
              group_id: projectId,
              group_type: 7,
            },
          ],
          per_page: COMMENT_PER_PAGE,
          page_num: 1,
        },
      }),
    ),
    getCurrentUserId(),
    // 作者名是补充信息，查询失败时降级为锚点 ext_data 里的 user
    loadProjectUserNames(projectId).catch(() => undefined),
  ]);
  return { comments: comments.result, currentUserId, userNames };
}

export function getProjectBoardMapTool(server: McpServer) {
  server.registerTool(
    'getProjectBoardMap',
    {
      title: 'getProjectBoardMap',
      description: getProjectBoardMapDescription,
      inputSchema,
    },
    toolWrap(
      async ({ project_id, search, image_id, group, include_links, include_annotations }) => {
        const [imagesResult, linksResult, sectorsResult, commentOptions] = await Promise.all([
          read(
            listProjectImagesOptions({
              query: {
                project_id,
                dds_status: '1',
                position: '1',
                show_cb_src: '1',
                comment: '1',
              },
            }),
          ),
          include_links
            ? read(getProjectMultiInfoOptions({ query: { project_id, detach: '1', links: '1' } }))
            : Promise.resolve(undefined),
          search
            ? read(listProjectSectorsOptions({ query: { project_id } }))
            : Promise.resolve(undefined),
          include_annotations ? loadBoardComments(project_id) : Promise.resolve(undefined),
        ]);

        const images = imagesResult.data;
        // 项目没有连线时接口返回 links: null，按空数组处理。
        const links = linksResult?.result.links ?? [];
        const sectors = sectorsResult?.data.sectors ?? [];

        return buildBoardMap(images.images, {
          search,
          image_id,
          group,
          links,
          sectors,
          ...(commentOptions ?? {}),
        }).markdown;
      },
    ),
  );
}
