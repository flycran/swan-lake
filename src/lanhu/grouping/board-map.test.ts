import { describe, expect, it } from 'vitest';
import type { CommentAnchor, ImageSummary } from '../../api';
import { buildBoardMap } from './board-map';

const image = (
  id: string,
  name: string,
  x: number,
  y: number,
  width = 100,
  height = 100,
  overrides: Partial<ImageSummary> = {},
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
  ...overrides,
});

const comment = (imageId: string, x: number, y: number): CommentAnchor => ({
  anchor_id: 'anchor-1',
  anchor_uuid: 'anchor-1',
  op_status: 1,
  op_time: 1,
  op_by: 'user-id',
  create_by: 'user-id',
  create_time: 1,
  update_time: 1,
  ext_data: JSON.stringify({
    position: { x, y },
    image_id: imageId,
    comment_id: 'comment-1',
    user: '张三',
    content_text: '间距不对',
  }),
  group_id: 'project-id',
  group_type: 7,
  resource_id: 'version-id',
  resource_type: 3,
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

  it('搜索覆盖文字卡片内容和链接卡片信息', () => {
    const images = [
      image('text', '文字卡片', 0, 0, 100, 100, {
        type: 'card',
        layout_data: JSON.stringify({ content: '住院医生站' }),
      }),
      image('link', '链接卡片', 500, 0, 100, 100, {
        sub_type: 'card_link',
        layout_data: JSON.stringify({ title: '项目官网', desc: '项目使用说明' }),
      }),
    ];

    const byText = buildBoardMap(images, { search: '住院医生站', links: [], comments: [] });
    expect(byText.selectedImages.map((item) => item.id)).toEqual(['text']);

    const byDesc = buildBoardMap(images, { search: '使用说明', links: [], comments: [] });
    expect(byDesc.selectedImages.map((item) => item.id)).toEqual(['link']);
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

  it('画板坐标、评论坐标和附近距离输出为整数', () => {
    const images = [image('left', '左组', 10.49, 20.51), image('right', '右组', 300.51, 20.6)];
    const result = buildBoardMap(images, { links: [], comments: [comment('left', 5.6, 7.4)] });

    expect(result.markdown).toContain(
      '{"name":"左组","id":"left","x":10,"y":21,"width":100,"height":100}',
    );
    expect(result.groups[0]?.nearby[0]?.distance).toBe(90);
    expect(result.markdown).toContain('"name":"G2","direction":"right","distance":90');
    expect(result.comments[0]).toMatchObject({ x: 6, y: 7 });
    expect(result.markdown).toContain('{"id":"comment-1","x":6,"y":7,"name":"张三"');
  });

  it('区分文字卡片和链接卡片，设计图不输出 type', () => {
    const images = [
      image('design', '首页', 0, 0, 375, 812),
      image('text', '临时说明', 5000, 0, 168, 53, {
        type: 'card',
        layout_data: JSON.stringify({ bgcolor: '#ffffff' }),
      }),
      image('link', '项目官网', 10000, 0, 560, 132, {
        sub_type: 'card_link',
        url: 'https://lanhuapp.com/img/card_link_bg1.png',
        layout_data: JSON.stringify({
          title: '项目官网',
          url: 'https://example.com/docs',
          desc: '项目使用说明',
        }),
      }),
    ];
    const result = buildBoardMap(images, { links: [], comments: [] });

    expect(result.markdown).toContain(
      '{"name":"首页","id":"design","x":0,"y":0,"width":375,"height":812}',
    );
    expect(result.markdown).toContain(
      '{"name":"临时说明","type":"text","id":"text","x":5000,"y":0,"width":168,"height":53}',
    );
    expect(result.markdown).toContain(
      '{"name":"项目官网","type":"link","id":"link","x":10000,"y":0,"width":560,"height":132,"url":"https://example.com/docs","desc":"项目使用说明"}',
    );
    expect(result.markdown).not.toContain('"type":"design"');
    expect(result.markdown).not.toContain('card_link_bg1.png');
  });

  it('支持设计图转代码的画板输出 codegen 标志', () => {
    const images = [
      image('supported', '支持', 0, 0, 100, 100, { dds_jump_status: 1 }),
      image('unsupported', '不支持', 200, 0, 100, 100, { dds_jump_status: 4 }),
    ];

    const result = buildBoardMap(images, { links: [], comments: [] });

    expect(result.markdown).toContain(
      '{"name":"支持","id":"supported","x":0,"y":0,"width":100,"height":100,"codegen":true}',
    );
    expect(result.markdown).not.toContain(
      '{"name":"不支持","id":"unsupported","x":200,"y":0,"width":100,"height":100,"codegen"',
    );
  });
});
