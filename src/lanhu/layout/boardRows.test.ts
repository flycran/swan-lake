import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImageSummary } from '../../api';
import { listProjectSectors } from '../../api';
import { groupByProjectSectors, groupVisually, normalizeBoardGroups } from './boardGrouping';
import { toBoardItems } from './boardModel';
import { partitionBoardRows } from './boardRows';

vi.mock('../../api', () => ({
  listProjectSectors: vi.fn(),
}));

const mockedApi = vi.mocked({ listProjectSectors });
const project_id = 'board-project';

function image(name: string, x: number, y: number, id = name): ImageSummary {
  return {
    id,
    name,
    type: 'image',
    sub_type: '',
    url: `https://example.com/${id}.png`,
    latest_version: `version-${id}`,
    layout_data: '',
    position_x: x,
    position_y: y,
    width: 100,
    height: 100,
  };
}

describe('board grouping', () => {
  beforeEach(() => {
    mockedApi.listProjectSectors.mockResolvedValue({
      data: {
        code: '00000',
        msg: 'success',
        data: { sectors: [{ id: 'sector', name: '流程', images: ['A', 'B', 'C'] }] },
      },
    } as never);
  });

  it('分组策略返回原始 images 组，标准化后才得到 BoardGrouping', async () => {
    const images = [image('A', 0, 0), image('B', 110, 0), image('C', 0, 120)];
    const rawGroups = await groupByProjectSectors(project_id, images);

    expect(rawGroups.groups).toHaveLength(1);
    expect(rawGroups.groups[0]?.images.map((image) => image.id)).toEqual(['A', 'B', 'C']);
    expect('items' in rawGroups.groups[0]!).toBe(false);
    expect('bounds' in rawGroups.groups[0]!).toBe(false);

    const items = toBoardItems(images);
    const itemById = new Map(items.map((item) => [item.id, item]));
    const grouping = normalizeBoardGroups(rawGroups, itemById);

    expect(grouping.groups).toHaveLength(1);
    expect(grouping.groups[0]?.items.map((item) => item.id)).toEqual(['A', 'B', 'C']);
    expect('rows' in grouping.groups[0]!).toBe(false);

    const layout = partitionBoardRows(grouping, { tolerance: 10 });
    expect(layout.groups[0]?.rows.map((row) => row.items.map((item) => item.id))).toEqual([
      ['A', 'B'],
      ['C'],
    ]);
    expect(layout).toEqual({ groups: layout.groups });
  });

  it('两种分组策略都返回原始组，并消费同一个标准化和行划分步骤', async () => {
    const images = [image('A', 0, 0), image('B', 110, 0), image('C', 0, 120)];
    const items = toBoardItems(images);
    const itemById = new Map(items.map((item) => [item.id, item]));

    const sectorRawGroups = await groupByProjectSectors(project_id, images);
    const visualRawGroups = groupVisually(images, { gap: 500 });
    const sectorLayout = partitionBoardRows(normalizeBoardGroups(sectorRawGroups, itemById), {
      tolerance: 10,
    });
    const visualLayout = partitionBoardRows(normalizeBoardGroups(visualRawGroups, itemById), {
      tolerance: 10,
    });

    expect(sectorLayout.groups[0]?.rows.map((row) => row.items.map((item) => item.id))).toEqual([
      ['A', 'B'],
      ['C'],
    ]);
    expect(visualLayout.groups.flatMap((group) => group.items.map((item) => item.id))).toEqual([
      'A',
      'B',
      'C',
    ]);
    expect(visualLayout.groups[0]?.rows.map((row) => row.items.map((item) => item.id))).toEqual([
      ['A', 'B'],
      ['C'],
    ]);
  });
});
