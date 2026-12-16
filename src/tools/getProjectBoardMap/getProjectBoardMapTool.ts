import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import {
  type EnvelopeOfCommentAnchorMulti,
  type EnvelopeOfMultiInfo,
  getProjectMultiInfo,
  listCommentAnchors,
  listProjectImages,
  listProjectSectors,
} from '../../api';
import { buildBoardMap } from '../../lanhu/grouping/board-map';
import { toolWrap } from '../../tool-result';
import { unwrap } from '../../utils/request-result-helpers';
import { project_id, search, text_offset } from '../../utils/schema';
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
  include_links: z.boolean().default(true).describe('是否读取 multi_info 中的连线（中立关联）'),
  include_annotations: z.boolean().default(true).describe('是否读取画板评论锚点'),
  text_offset,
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
        const [imagesResult, linksResult, anchorsResult, sectorsResult] = await Promise.all([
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
            ? listCommentAnchors({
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
                  op_status: 1,
                  page_num: 1,
                },
              })
            : Promise.resolve(undefined),
          search ? listProjectSectors({ query: { project_id } }) : Promise.resolve(undefined),
        ]);

        const images = unwrap(imagesResult).data;
        const links = linksResult ? requireLinks(unwrap(linksResult)) : [];
        const anchors = anchorsResult ? requireAnchors(unwrap(anchorsResult)) : [];
        const sectors = sectorsResult ? unwrap(sectorsResult).data.sectors : [];

        return buildBoardMap(images.images, {
          search,
          image_id,
          group,
          links,
          comments: anchors,
          sectors,
        }).markdown;
      },
    ),
  );
}

function requireLinks(envelope: EnvelopeOfMultiInfo) {
  if (!envelope.result) {
    throw new TypeError('multi_info.result.links 缺失');
  }
  // 项目没有连线时接口返回 links: null，按空数组处理。
  return envelope.result.links ?? [];
}

function requireAnchors(envelope: EnvelopeOfCommentAnchorMulti) {
  if (!Array.isArray(envelope.result.anchors)) {
    throw new TypeError('comment_anchor_multi.result.anchors 缺失');
  }
  return envelope.result.anchors;
}
