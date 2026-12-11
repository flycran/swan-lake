import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import {
  type EnvelopeOfCommentAnchorMulti,
  type EnvelopeOfMultiInfo,
  getProjectMultiInfo,
  listCommentAnchors,
  listProjectImages,
} from '../../api';
import { buildBoardMap } from '../../lanhu/layout/boardMap';
import { toolWrap } from '../../tool-result';
import { unwrap } from '../../utils/request-result-helpers';
import { project_id, search, text_offset } from '../../utils/schema';
import getProjectBoardMapDescription from './getProjectBoardMap.md' with { type: 'text' };

const gap = z
  .number()
  .positive()
  .max(10000)
  .optional()
  .describe(
    '仅 grouping=visual 时生效：具体分组聚类阈值（逻辑像素）。两个画板矩形的空白距离不超过该值时归入同一分组。默认按画板尺寸自动估算',
  );

const inputSchema = z.object({
  project_id,
  grouping: z
    .enum(['sector', 'visual'])
    .default('sector')
    .describe('分组方式：sector 使用分组接口 project_sectors（默认）；visual 使用画板坐标自动聚类'),
  gap,
  search,
  include_links: z.boolean().default(true).describe('是否读取 multi_info 中的连线（中立关联）'),
  include_annotations: z.boolean().default(true).describe('是否读取总看板与画板上的注释锚点'),
  text_offset,
});

export type getProjectBoardMapParams = z.output<typeof inputSchema>;

export function getProjectBoardMapTool(server: McpServer) {
  server.registerTool(
    'getProjectBoardMap',
    {
      // TODO: 发布前去掉实验性标志
      title: 'getProjectBoardMap（实验性）',
      description: getProjectBoardMapDescription,
      inputSchema,
      _meta: { 'swan-lake/experimental': true },
    },
    toolWrap(async ({ project_id, grouping, gap, search, include_links, include_annotations }) => {
      const [imagesResult, linksResult, anchorsResult] = await Promise.all([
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
              query: { project_id, img_limit: '500', detach: '1', links: '1' },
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
                per_page: 500,
                op_status: 1,
                page_num: 1,
              },
            })
          : Promise.resolve(undefined),
      ]);

      const images = unwrap(imagesResult).data;
      const links = linksResult ? requireLinks(unwrap(linksResult)) : [];
      const anchors = anchorsResult ? requireAnchors(unwrap(anchorsResult)) : [];

      const common = { links, anchors, search };
      const result = await buildBoardMap(
        images.images,
        images.name,
        grouping === 'sector'
          ? { grouping, project_id, ...common }
          : { grouping, project_id, gap, ...common },
      );
      return result.mermaid;
    }),
  );
}

function requireLinks(envelope: EnvelopeOfMultiInfo) {
  if (!envelope.result?.links) {
    throw new TypeError('multi_info.result.links 缺失');
  }
  return envelope.result.links;
}

function requireAnchors(envelope: EnvelopeOfCommentAnchorMulti) {
  return envelope.result.anchors;
}
