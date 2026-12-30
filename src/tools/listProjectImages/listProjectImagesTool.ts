import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import type { ImageSummary } from '../../api';
import {
  listProjectImagesOptions,
  listProjectSectorsOptions,
} from '../../api/@tanstack/react-query.gen';
import { read } from '../../lanhu/api/query-client';
import { supportsCodegen } from '../../lanhu/codegen/model';
import { toolWrap } from '../../tool-result';
import { paginateSlice } from '../../utils';
import {
  limit,
  no_cache,
  offset,
  project_id,
  search,
  sector_id,
  text_offset,
} from '../../utils/schema';
import listProjectImagesDescription from './listProjectImages.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  sector_id,
  limit,
  offset,
  search,
  text_offset,
  no_cache,
});

export type listProjectImagesParams = z.output<typeof inputSchema>;

export function listProjectImagesTool(server: McpServer) {
  server.registerTool(
    'listProjectImages',
    {
      description: listProjectImagesDescription,
      inputSchema,
    },
    toolWrap(async ({ project_id, sector_id, limit, offset, search }) => {
      const { data } = await read(
        listProjectImagesOptions({ query: { project_id, dds_status: '1' } }),
      );
      let images = data.images.filter(
        (image) => image.type !== 'card' && image.sub_type !== 'card_link',
      );

      if (sector_id) {
        const sectors = (await read(listProjectSectorsOptions({ query: { project_id } }))).data
          .sectors;
        const sector = sectors.find((e) => e.id === sector_id);
        if (!sector) throw new Error('分组不存在');
        const ids = new Set(sector.images);
        images = images.filter((e) => ids.has(e.id));
      }
      const matched = search ? images.filter((e) => e.name.includes(search)) : images;

      return {
        name: data.name,
        total: matched.length,
        images: paginateSlice(matched, limit, offset).map((e) => ({
          name: e.name,
          id: e.id,
          url: e.url,
          width: e.width,
          height: e.height,
          update_time: e.update_time,
          ...(supportsCodegen(e) ? { codegen: true } : {}),
        })),
      };
    }),
  );
}
