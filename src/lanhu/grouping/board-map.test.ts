import { describe, expect, it } from 'vitest';
import type { ImageSummary } from '../../api';
import { buildBoardMap } from './board-map';

const image = (
  id: string,
  name: string,
  x: number,
  y: number,
  width = 100,
  height = 100,
): ImageSummary => ({
  id,
  name,
  type: 'image',
  sub_type: '',
  url: '',
  latest_version: '',
  layout_data: '',
  position_x: x,
  position_y: y,
  width,
  height,
});

describe('buildBoardMap', () => {
  it('拒绝非法几何和重复 id', () => {
    expect(() =>
      buildBoardMap([image('bad', 'Bad', Number.NaN, 0, 100, 100)], { links: [], comments: [] }),
    ).toThrow('bad.position_x 必须是有限数字');
    expect(() =>
      buildBoardMap([image('bad', 'Bad', 0, 0, 0, 100)], { links: [], comments: [] }),
    ).toThrow('bad.width 和 bad.height 必须大于 0');
    expect(() =>
      buildBoardMap([image('same', 'A', 0, 0, 100, 100), image('same', 'B', 200, 0, 100, 100)], {
        links: [],
        comments: [],
      }),
    ).toThrow('image id 重复：same');
  });

  it('搜索前解码 HTML 实体和 sector 名称', () => {
    const images = [
      image('encoded', 'A &#x2F; B', 0, 0),
      image('sector-image', '用户列表', 2000, 0, 100, 100),
    ];
    const sectors = [
      {
        id: 'sector',
        name: '用户 &amp; 权限',
        images: ['sector-image'],
      },
    ];

    const byName = buildBoardMap(images, { search: 'A / B', links: [], comments: [] });
    expect(byName.groups).toHaveLength(1);
    expect(byName.selectedImages[0]?.id).toBe('encoded');

    const bySector = buildBoardMap(images, {
      search: '用户 & 权限',
      sectors,
      links: [],
      comments: [],
    });
    expect(bySector.groups).toHaveLength(1);
    expect(bySector.selectedImages[0]?.id).toBe('sector-image');
  });

  it('已返回的邻组省略 images 字段', () => {
    const images = [
      image('left', '左组', 0, 0, 1000, 1000),
      image('right', '右组', 2500, 0, 100, 100),
    ];
    const result = buildBoardMap(images, { links: [], comments: [] });

    expect(result.groups).toHaveLength(2);
    expect(result.groups[0]?.nearby[0]?.label).toBe('G2');
    expect(result.groups[0]?.nearby[0]?.images).toBeUndefined();
    expect(result.markdown).toContain('"name":"G2"');
    expect(result.markdown).not.toContain('"images":[]');
  });
});
