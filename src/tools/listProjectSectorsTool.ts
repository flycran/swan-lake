import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import type { ImageSummary } from '../api';
import { listProjectImages, listProjectSectors } from '../api';
import { FormatContent, paginateSlice, textOffsetSlice } from '../utils';
import { isBusinessSuccess, isFailureResult } from '../utils/request-result-helpers';
import { limit, offset, project_id, search, text_offset } from '../utils/schema';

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
});

export type listProjectSectorsParams = z.output<typeof inputSchema>;

export function listProjectSectorsTool(server: McpServer) {
  server.registerTool(
    'listProjectSectors',
    {
      description: '返回该Project下所有Sectors（分组）',
      inputSchema,
    },
    async ({ project_id, limit, offset, search, text_offset, expand_images }) => {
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

      const sectors = listProjectSectorsRes.data.data.sectors;

      // 画板 id -> 画板摘要，用于把分组的 images_ids 展开为 images
      let imageById: Map<string, ImageSummary> | undefined;
      if (expand_images) {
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
        const imageList = listProjectImagesRes.data.data.images;
        imageById = new Map(imageList.map((e) => [e.id, e]));
      }

      const output = {
        total: sectors.length,
        sectors: paginateSlice(
          search ? sectors.filter((e) => e.name.includes(search)) : sectors,
          limit,
          offset,
        ).map((e) => ({
          name: e.name,
          id: e.id,
          ...(imageById
            ? {
                images: e.images
                  .map((id) => imageById.get(id))
                  .filter((image) => image !== undefined)
                  .map((image) => ({
                    name: image.name,
                    id: image.id,
                    url: image.url,
                    width: image.width,
                    height: image.height,
                    update_time: image.update_time,
                  })),
              }
            : {
                images_ids: e.images,
              }),
        })),
      };
      if (text_offset) {
        return FormatContent.text(textOffsetSlice(output, text_offset));
      }
      return FormatContent.text(JSON.stringify(output));
    },
  );
}
