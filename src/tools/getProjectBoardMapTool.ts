import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { listProjectImages } from '../api';
import { buildBoardMap } from '../lanhu/layout/boardMap';
import { ToolResult, toolWrap } from '../tool-result';
import { unwrap } from '../utils/request-result-helpers';
import { project_id, search, text_offset } from '../utils/schema';

const gap = z
  .number()
  .positive()
  .max(10000)
  .optional()
  .describe(
    '区域聚类阈值（逻辑像素）：两个画板矩形的空白距离不超过该值时归入同一区域。多数情况下无需自定义。默认按画板尺寸自动估算。调大分组更粗，调小分组更细',
  );
const tight_gap = z
  .number()
  .positive()
  .max(10000)
  .optional()
  .describe(
    '邻近组聚类阈值（逻辑像素），必须不大于 gap。多数情况下无需自定义。默认取 gap 的 55%。同一区域内可按更小的空白距离再分成邻近组',
  );
const inputSchema = z.object({
  project_id,
  gap,
  tight_gap,
  search,
  text_offset,
});

export type getProjectBoardMapParams = z.output<typeof inputSchema>;

export function getProjectBoardMapTool(server: McpServer) {
  server.registerTool(
    'getProjectBoardMap',
    {
      title: 'getProjectBoardMap（实验性）',
      description:
        '【实验性】按画板位置生成总看板 Markdown 大纲，输出「区域 → 邻近组 → 行」。每块画板都带 image_id。只看位置，不读取目录；目录请用 listProjectSectors。结果依赖设计师是否按视觉关系规范摆放画板，摆放随意时自动分组不一定完全准确。',
      inputSchema,
      _meta: { 'swan-lake/experimental': true },
    },
    toolWrap(async ({ project_id, gap, tight_gap, search }) => {
      const { data } = unwrap(await listProjectImages({ query: { project_id } }));
      const result = buildBoardMap(data.images, data.name, {
        gap,
        tightGap: tight_gap,
        search,
      });

      if (result.unpositionedCount > 0) {
        ToolResult.notice(
          `${result.unpositionedCount} 个画板缺少 position_x/position_y/width/height，已列在大纲末尾`,
        );
      }

      return result.report;
    }),
  );
}
