import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommentAnchor, ImageSummary } from '../../api';
import { listProjectSectors } from '../../api';
import { buildBoardMap } from './boardMap';

vi.mock('../../api', () => ({
  listProjectSectors: vi.fn(),
}));

const mockedApi = vi.mocked({ listProjectSectors });

const project_id = 'board-project';

function image(
  name: string,
  x: number,
  y: number,
  width = 100,
  height = 100,
  id = `id-${name}`,
  extra: Partial<ImageSummary> = {},
): ImageSummary {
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
    width,
    height,
    ...extra,
  };
}

function anchor(id: string, resourceType: 3 | 7, extData: Record<string, unknown>): CommentAnchor {
  return {
    anchor_id: id,
    anchor_uuid: id,
    op_status: 1,
    op_time: 1,
    op_by: 'user',
    create_by: 'user',
    create_time: 1,
    update_time: 1,
    ext_data: JSON.stringify(extData),
    group_id: 'project',
    group_type: 7,
    resource_id: resourceType === 7 ? 'project' : `version-${extData.image_id}`,
    resource_type: resourceType,
  };
}

function section(text: string, id: string): string {
  const start = text.indexOf(`subgraph ${id}[`);
  if (start < 0) return '';
  const next = text.indexOf('\n  subgraph ', start + 1);
  return text.slice(start, next < 0 ? text.length : next);
}

describe('buildBoardMap', () => {
  beforeEach(() => {
    mockedApi.listProjectSectors.mockResolvedValue({
      data: { code: '00000', msg: 'success', data: { sectors: [] } },
    } as never);
  });

  it('视觉分支把同一区域的画板按行和 x 顺序输出', async () => {
    const images = [
      image('C', 220, 0),
      image('A', 0, 0),
      image('B', 110, 0),
      image('D', 0, 120),
      image('E', 110, 120),
      image('F', 220, 120),
    ];

    const result = await buildBoardMap(images, '测试项目', {
      project_id,
      grouping: 'visual',
      gap: 50,
      links: [],
      anchors: [],
    });
    const group = section(result.mermaid, 'G0');

    expect(result.boardCount).toBe(6);
    expect(result.groupCount).toBe(1);
    const firstRow = section(group, 'G0R0');
    const secondRow = section(group, 'G0R1');

    expect(firstRow.indexOf('id-A')).toBeLessThan(firstRow.indexOf('id-B'));
    expect(firstRow.indexOf('id-B')).toBeLessThan(firstRow.indexOf('id-C'));
    expect(secondRow.indexOf('id-D')).toBeLessThan(secondRow.indexOf('id-E'));
    expect(secondRow.indexOf('id-E')).toBeLessThan(secondRow.indexOf('id-F'));
    expect(group).toContain('G0I0 ~~~ G0I1');
    expect(group).toContain('G0I1 ~~~ G0I2');
    expect(group).toContain('G0I3 ~~~ G0I4');
    expect(group).toContain('G0I4 ~~~ G0I5');
    expect(group).toContain('G0R0 ~~~ G0R1');
  });

  it('默认用 project_sectors 分组，并把未被引用的 images 输出为未分组', async () => {
    mockedApi.listProjectSectors.mockResolvedValue({
      data: {
        code: '00000',
        msg: 'success',
        data: { sectors: [{ id: 's1', name: '流程', images: ['a', 'b'] }] },
      },
    } as never);
    const images = [
      image('登录页', 0, 0, 100, 100, 'a'),
      image('首页', 110, 0, 100, 100, 'b'),
      image('便签', 220, 0, 80, 40, 'note', {
        type: 'card',
        layout_data: JSON.stringify({ bgcolor: '#FFF' }),
      }),
    ];
    const result = await buildBoardMap(images, '测试项目', {
      project_id,
      grouping: 'sector',
      links: [],
      anchors: [],
    });

    expect(result.groupingMethod).toBe('sector');
    expect(result.groupCount).toBe(2);
    expect(result.layout.groups.map((group) => group.label)).toEqual(['流程', '未分组']);
    expect(result.layout.groups[1]?.rows[0]?.items.map((item) => item.id)).toEqual(['note']);
    expect(result.mermaid).toContain('subgraph G0["流程"]');
    expect(result.mermaid).toContain('subgraph G1["未分组"]');
    expect(result.mermaid).toContain('📝 便签');
    expect(result.mermaid).toContain('%% bgcolor: #FFF');
    expect(mockedApi.listProjectSectors).toHaveBeenCalledWith({ query: { project_id } });
  });

  it('把 set / setChild 资源也作为设计画板输出', async () => {
    const images = [
      image('02 · 色彩与图形', 0, 0, 100, 100, 'set', { type: 'set' }),
      image('04 · 组件与变量', 0, 0, 100, 100, 'set-child', { type: 'setChild' }),
    ];
    const result = await buildBoardMap(images, '测试项目', {
      project_id,
      grouping: 'sector',
      links: [],
      anchors: [],
    });

    expect(result.boardCount).toBe(2);
    expect(result.items.map((item) => item.kind)).toEqual(['design', 'design']);
    expect(result.mermaid).toContain('02 · 色彩与图形');
    expect(result.mermaid).toContain('04 · 组件与变量');
  });

  it('同一个 image 可以出现在多个分组', async () => {
    mockedApi.listProjectSectors.mockResolvedValue({
      data: {
        code: '00000',
        msg: 'success',
        data: {
          sectors: [
            { id: 's1', name: '流程', images: ['a', 'b'] },
            { id: 's2', name: '复用', images: ['a', 'c'] },
          ],
        },
      },
    } as never);
    const images = [
      image('登录页', 0, 0, 100, 100, 'a'),
      image('首页', 110, 0, 100, 100, 'b'),
      image('详情页', 0, 120, 100, 100, 'c'),
    ];
    const result = await buildBoardMap(images, '测试项目', {
      project_id,
      grouping: 'sector',
      links: [],
      anchors: [],
    });

    expect(result.groupCount).toBe(2);
    expect(result.layout.groups.map((group) => group.label)).toEqual(['流程', '复用']);
    expect(result.layout.groups[0]?.items.map((item) => item.id)).toEqual(['a', 'b']);
    expect(result.layout.groups[1]?.items.map((item) => item.id)).toEqual(['a', 'c']);
    expect(result.mermaid).toContain('subgraph G0["流程"]');
    expect(result.mermaid).toContain('subgraph G1["复用"]');
    expect(result.mermaid.match(/board: a \|/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('重复 image 的连线按共同分组展开，没有共同分组时逐节点连线', async () => {
    mockedApi.listProjectSectors.mockResolvedValue({
      data: {
        code: '00000',
        msg: 'success',
        data: {
          sectors: [
            { id: 's1', name: '流程', images: ['a', 'b'] },
            { id: 's2', name: '复用', images: ['a', 'c'] },
          ],
        },
      },
    } as never);
    const images = [
      image('登录页', 0, 0, 100, 100, 'a'),
      image('首页', 110, 0, 100, 100, 'b'),
      image('详情页', 0, 120, 100, 100, 'c'),
      image('外部', 120, 120, 100, 100, 'd'),
    ];
    const result = await buildBoardMap(images, '测试项目', {
      project_id,
      grouping: 'sector',
      links: [
        { id: 'same-group', parent: 'a', son: 'b', explain: '' },
        { id: 'no-common', parent: 'a', son: 'd', explain: '关联' },
      ],
      anchors: [],
    });

    expect(result.mermaid).toContain('G0I0 --> G0I1');
    expect(result.mermaid).toContain('G0I0 -- "关联" --> G2I0');
    expect(result.mermaid).toContain('G1I0 -- "关联" --> G2I0');
  });

  it('sector 内重复引用 image 时直接抛出异常', async () => {
    mockedApi.listProjectSectors.mockResolvedValue({
      data: {
        code: '00000',
        msg: 'success',
        data: {
          sectors: [{ id: 's1', name: '流程', images: ['a', 'a'] }],
        },
      },
    } as never);

    await expect(
      buildBoardMap([image('登录页', 0, 0, 100, 100, 'a')], '测试项目', {
        project_id,
        grouping: 'sector',
        links: [],
        anchors: [],
      }),
    ).rejects.toThrow('分组 s1 重复引用 image：a');
  });

  it('sector 引用不存在的 image 时直接抛出异常', async () => {
    mockedApi.listProjectSectors.mockResolvedValue({
      data: {
        code: '00000',
        msg: 'success',
        data: { sectors: [{ id: 's1', name: '流程', images: ['missing'] }] },
      },
    } as never);

    await expect(
      buildBoardMap([image('登录页', 0, 0, 100, 100, 'a')], '测试项目', {
        project_id,
        grouping: 'sector',
        links: [],
        anchors: [],
      }),
    ).rejects.toThrow('分组 s1 引用了不存在的 image：missing');
  });

  it('ext_data JSON 解析失败时直接抛出异常', async () => {
    const images = [image('登录页', 0, 0, 100, 100, 'a')];
    const anchors = [anchor('bad-json', 3, { image_id: 'a' })];
    anchors[0]!.ext_data = '{broken';

    await expect(
      buildBoardMap(images, '测试项目', {
        project_id,
        grouping: 'sector',
        links: [],
        anchors,
      }),
    ).rejects.toThrow();
  });

  it('ext_data.image_id 非 string 时直接抛出异常', async () => {
    const images = [image('登录页', 0, 0, 100, 100, 'a')];
    await expect(
      buildBoardMap(images, '测试项目', {
        project_id,
        grouping: 'sector',
        links: [],
        anchors: [anchor('bad-image-id', 3, { image_id: 123 })],
      }),
    ).rejects.toThrow('ext_data.image_id 必须是 string');
  });

  it('画板注释缺少 ext_data.image_id 时直接抛出异常', async () => {
    const images = [image('登录页', 0, 0, 100, 100, 'a')];
    await expect(
      buildBoardMap(images, '测试项目', {
        project_id,
        grouping: 'sector',
        links: [],
        anchors: [
          anchor('missing-image-id', 3, {
            position: { x: 1, y: 2 },
            content_text: '画板内容',
          }),
        ],
      }),
    ).rejects.toThrow('ext_data.image_id 必须是 string');
  });

  it('画板注释引用不存在 image 时直接抛出异常', async () => {
    const images = [image('登录页', 0, 0, 100, 100, 'a')];
    await expect(
      buildBoardMap(images, '测试项目', {
        project_id,
        grouping: 'sector',
        links: [],
        anchors: [
          anchor('missing-image', 3, {
            position: { x: 1, y: 2 },
            image_id: 'missing',
            version_id: 'version-missing',
            content_text: '画板内容',
          }),
        ],
      }),
    ).rejects.toThrow('引用了不存在的 image：missing');
  });

  it('解析链接卡片额外信息并参与搜索', async () => {
    const images = [
      image('文档', 0, 0, 100, 100, 'doc', {
        sub_type: 'card_link',
        layout_data: JSON.stringify({
          url: 'https://example.com/spec',
          title: '需求文档',
          desc: '产品说明',
        }),
      }),
    ];
    const result = await buildBoardMap(images, '测试项目', {
      project_id,
      grouping: 'sector',
      links: [],
      anchors: [],
      search: 'example.com',
    });

    expect(result.mermaid).toContain('🔗 需求文档');
    expect(result.mermaid).toContain('%% url: https://example.com/spec');
    expect(result.mermaid).toContain('%% desc: 产品说明');
  });

  it('连线的 JSON explain 只保留 value 作为标签', async () => {
    const result = await buildBoardMap(
      [image('登录页', 0, 0, 100, 100, 'a'), image('首页', 110, 0, 100, 100, 'b')],
      '测试项目',
      {
        project_id,
        grouping: 'sector',
        links: [
          {
            id: 'link-1',
            parent: 'a',
            son: 'b',
            explain: JSON.stringify({ height: '26', width: '48', value: '132132' }),
          },
        ],
        anchors: [],
      },
    );

    expect(result.mermaid).toContain('-- "132132" -->');
    expect(result.mermaid).not.toContain('height');
  });

  it('multi_info 连线保持中立表达，注释按 resource_type 区分', async () => {
    const result = await buildBoardMap(
      [image('登录页', 0, 0, 100, 100, 'a'), image('首页', 110, 0, 100, 100, 'b')],
      '测试项目',
      {
        project_id,
        grouping: 'sector',
        links: [{ id: 'link-1', parent: 'a', son: 'b', explain: '' }],
        anchors: [
          anchor('anchor-a', 3, {
            position: { x: 1, y: 2 },
            image_id: 'a',
            version_id: 'version-a',
            content_text: '这里的间距不对',
          }),
          anchor('anchor-loose', 7, {
            position: { x: 500, y: 120 },
            content_text: '整体流程还要补充',
          }),
        ],
      },
    );

    expect(result.linkCount).toBe(1);
    expect(result.commentCount).toBe(2);
    expect(result.mermaid).toMatch(/G\dI\d --> G\dI\d/);
    expect(result.mermaid).toContain('💬 这里的间距不对');
    expect(result.mermaid).toContain('💬 整体流程还要补充');
  });

  it('连线引用不存在 image 时直接抛出异常', async () => {
    const images = [image('登录页', 0, 0, 100, 100, 'a')];
    await expect(
      buildBoardMap(images, '测试项目', {
        project_id,
        grouping: 'sector',
        links: [{ id: 'link-1', parent: 'a', son: 'missing', explain: '' }],
        anchors: [],
      }),
    ).rejects.toThrow('连线引用了不存在的 image：missing');
  });

  it('距离远的两组画板拆成不同分组，并按阅读顺序排列', async () => {
    const result = await buildBoardMap([image('右', 1000, 0), image('左', 0, 0)], '测试项目', {
      project_id,
      grouping: 'visual',
      gap: 50,
      links: [],
      anchors: [],
    });

    expect(result.groupCount).toBe(2);
    expect(result.mermaid.indexOf('subgraph G0["左"]')).toBeLessThan(
      result.mermaid.indexOf('subgraph G1["右"]'),
    );
  });

  it('可以按 gap 把距离较远的画板分成不同分组', async () => {
    const result = await buildBoardMap([image('左', 0, 0), image('右', 260, 0)], '测试项目', {
      project_id,
      grouping: 'visual',
      gap: 120,
      links: [],
      anchors: [],
    });

    expect(result.groupCount).toBe(2);
    expect(result.mermaid).toContain('subgraph G0["左"]');
    expect(result.mermaid).toContain('subgraph G1["右"]');
  });

  it('多数名称共享前缀时用多数前缀作为标签', async () => {
    const images = [
      image('合作医院-已申请', 0, 0),
      image('合作医院-已完成', 110, 0),
      image('合作医院-申请阅片', 220, 0),
      image('合作医院-信息详情', 330, 0),
      image('合作医院-阅片详情', 440, 0),
      image('头像', 550, 0, 40, 40),
    ];
    const result = await buildBoardMap(images, '测试项目', {
      project_id,
      grouping: 'visual',
      gap: 50,
      links: [],
      anchors: [],
    });

    expect(result.mermaid).toContain('合作医院');
  });

  it('解码画板名里的 HTML 实体', async () => {
    const result = await buildBoardMap(
      [image('A&#x2F;B', 0, 0, 100, 100, 'image-id')],
      '测试项目',
      { project_id, grouping: 'visual', gap: 50, links: [], anchors: [] },
    );

    expect(result.mermaid).toContain('A/B');
    expect(result.mermaid).not.toContain('&#x2F;');
  });

  it('默认在画板名后附 image_id', async () => {
    const result = await buildBoardMap([image('首页', 0, 0)], '测试项目', {
      project_id,
      grouping: 'visual',
      gap: 50,
      links: [],
      anchors: [],
    });

    expect(result.mermaid).toContain('"01 · 首页"');
  });

  it('search 命中画板时返回整个分组', async () => {
    const images = [image('登录页', 0, 0), image('首页', 110, 0), image('详情页', 0, 120)];
    const result = await buildBoardMap(images, '测试项目', {
      project_id,
      grouping: 'visual',
      gap: 50,
      links: [],
      anchors: [],
      search: '登录',
    });

    expect(result.boardCount).toBe(3);
    expect(result.groupCount).toBe(1);
    expect(result.mermaid).toContain('"01 · 登录页"');
    expect(result.mermaid).toContain('"02 · 首页"');
    expect(result.mermaid).toContain('"03 · 详情页"');
  });

  it('search 只返回命中分组，但保留原始分组编号', async () => {
    const images = [image('一', 0, 0), image('二', 1000, 0), image('三', 2000, 0)];
    const result = await buildBoardMap(images, '测试项目', {
      project_id,
      grouping: 'visual',
      gap: 50,
      links: [],
      anchors: [],
      search: '二',
    });

    expect(result.mermaid).toContain('subgraph G1["二"]');
    expect(result.mermaid).not.toContain('subgraph G0[');
    expect(result.mermaid).not.toContain('subgraph G2[');
  });

  it('search 也匹配 image_id', async () => {
    const result = await buildBoardMap([image('登录页', 0, 0, 100, 100, 'image-123')], '测试项目', {
      project_id,
      grouping: 'visual',
      gap: 50,
      links: [],
      anchors: [],
      search: 'image-123',
    });

    expect(result.boardCount).toBe(1);
    expect(result.mermaid).toContain('"01 · 登录页"');
    expect(result.mermaid).toContain('%% board: image-123 |');
  });
});
