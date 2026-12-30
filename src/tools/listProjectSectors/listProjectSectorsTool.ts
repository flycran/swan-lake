import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import type { ImageSummary } from '../../api';
import {
  listProjectImagesOptions,
  listProjectSectorsOptions,
} from '../../api/@tanstack/react-query.gen';
import { read } from '../../lanhu/api/query-client';
import { toolWrap } from '../../tool-result';
import { paginateSlice } from '../../utils';
import { limit, no_cache, offset, project_id, search, text_offset } from '../../utils/schema';
import listProjectSectorsDescription from './listProjectSectors.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  limit,
  offset,
  search,
  text_offset,
  expand_images: z
    .boolean()
    .optional()
    .describe('启用后将每个分组的 images_ids 展开为 images（包含画板名称、尺寸、url 等详细信息）'),
  no_cache,
});

export type listProjectSectorsParams = z.output<typeof inputSchema>;

export function listProjectSectorsTool(server: McpServer) {
  server.registerTool(
    'listProjectSectors',
    {
      description: listProjectSectorsDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, limit, offset, search, expand_images }) => {
      const sectors = (await read(listProjectSectorsOptions({ query: { project_id } }))).data
        .sectors;
      const matched = search ? sectors.filter((e) => e.name.includes(search)) : sectors;

      // 画板 id -> 画板摘要，用于把分组的 images_ids 展开为 images
      let imageById: Map<string, ImageSummary> | undefined;
      if (expand_images) {
        const imageList = (await read(listProjectImagesOptions({ query: { project_id } }))).data
          .images;
        imageById = new Map(imageList.map((e) => [e.id, e]));
      }

      return {
        total: matched.length,
        sectors: paginateSlice(matched, limit, offset).map((e) => ({
          name: e.name,
          id: e.id,
          ...(imageById
            ? {
                images: e.images
                  .map((id) => imageById.get(id))
                  .filter((item) => item !== undefined)
                  .map((item) => ({
                    name: item.name,
                    id: item.id,
                    url: item.url,
                    width: item.width,
                    height: item.height,
                    update_time: item.update_time,
                  })),
              }
            : {
                images_ids: e.images,
              }),
        })),
      };
    }),
  );
}
