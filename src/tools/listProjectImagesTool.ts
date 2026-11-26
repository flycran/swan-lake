import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { listProjectImages, listProjectSectors } from '../api';
import { FormatContent, paginateSlice, textOffsetSlice } from '../utils';
import { isBusinessSuccess, isFailureResult } from '../utils/request-result-helpers';
import { limit, offset, project_id, search, sector_id, text_offset } from '../utils/schema';

const inputSchema = z.object({
  project_id,
  sector_id,
  limit,
  offset,
  search,
  text_offset,
});

export type listProjectImagesParams = z.output<typeof inputSchema>;

export function listProjectImagesTool(server: McpServer) {
  server.registerTool(
    'listProjectImages',
    {
      description: '返回该Project下所有Images（画板）',
      inputSchema,
    },
    async ({ project_id, sector_id, limit, offset, search, text_offset }) => {
      const listProjectImagesRes = await listProjectImages({
        query: {
          project_id,
        },
      });

      if (isFailureResult(listProjectImagesRes)) {
        return FormatContent.text(String(listProjectImagesRes.error));
      }
      if (!isBusinessSuccess(listProjectImagesRes)) {
        return FormatContent.text(listProjectImagesRes.data.msg);
      }

      let images = listProjectImagesRes.data.data.images;

      if (sector_id) {
        const listProjectSectorsRes = await listProjectSectors({
          query: {
            project_id,
          },
        });
        if (isFailureResult(listProjectSectorsRes)) {
          return FormatContent.text(String(listProjectSectorsRes.error));
        }
        if (!isBusinessSuccess(listProjectSectorsRes)) {
          return FormatContent.text(listProjectSectorsRes.data.msg);
        }
        const sector = listProjectSectorsRes.data.data.sectors.find((e) => e.id === sector_id);
        if (!sector) {
          return FormatContent.text('分组不存在');
        }
        const ids = new Set(sector.images);
        images = images.filter((e) => ids.has(e.id));
      }

      const output = {
        name: listProjectImagesRes.data.data.name,
        total: images.length,
        images: paginateSlice(
          search ? images.filter((e) => e.name.includes(search)) : images,
          limit,
          offset,
        ).map((e) => ({
          name: e.name,
          id: e.id,
          url: e.url,
          width: e.width,
          height: e.height,
          update_time: e.update_time,
        })),
      };
      if (text_offset) {
        return FormatContent.text(textOffsetSlice(output, text_offset));
      }
      return FormatContent.text(JSON.stringify(output));
    },
  );
}
