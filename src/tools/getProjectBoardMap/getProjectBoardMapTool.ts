import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import {
  getProjectMultiInfo,
  listCommentsByResources,
  listProjectImages,
  listProjectSectors,
} from '../../api';
import { loadProjectUserNames, tryGetCurrentUserId } from '../../lanhu/comment/user';
import { buildBoardMap } from '../../lanhu/grouping/board-map';
import { toolWrap } from '../../tool-result';
import { unwrap } from '../../utils/request-result-helpers';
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
        const [imagesResult, linksResult, commentsResult, sectorsResult, userResult, userNames] =
          await Promise.all([
            listProjectImages({
              query: {
                project_id,
                dds_status: '1',
                position: '1',
                show_cb_src: '1',
                comment: '1',
              },
            }),
            include_links
              ? getProjectMultiInfo({
                  query: { project_id, detach: '1', links: '1' },
                })
              : Promise.resolve(undefined),
            include_annotations
              ? listCommentsByResources({
                  body: {
                    resources: [
                      {
                        resource_id: project_id,
                        resource_type: 7,
                        group_id: project_id,
                        group_type: 7,
                      },
                    ],
                    per_page: COMMENT_PER_PAGE,
                    page_num: 1,
                  },
                })
              : Promise.resolve(undefined),
            search ? listProjectSectors({ query: { project_id } }) : Promise.resolve(undefined),
            // 作者名与 from_self 都是补充信息，查询失败时降级，不影响看板主输出
            include_annotations ? tryGetCurrentUserId() : Promise.resolve(undefined),
            include_annotations
              ? loadProjectUserNames(project_id).catch(() => undefined)
              : Promise.resolve(undefined),
          ]);

        const images = unwrap(imagesResult).data;
        // 项目没有连线时接口返回 links: null，按空数组处理。
        const links = linksResult ? (unwrap(linksResult).result.links ?? []) : [];
        const comments = commentsResult ? unwrap(commentsResult).result : undefined;
        const sectors = sectorsResult ? unwrap(sectorsResult).data.sectors : [];
        const currentUserId = userResult;

        return buildBoardMap(images.images, {
          search,
          image_id,
          group,
          links,
          comments,
          currentUserId,
          userNames,
          sectors,
        }).markdown;
      },
    ),
  );
}
