import { describe, expect, it } from 'vitest';
import type { ImageSummary } from '../../api';
import { buildBoardMap } from './boardMap';

function image(
  name: string,
  x: number,
  y: number,
  width = 100,
  height = 100,
  id = `id-${name}`,
): ImageSummary {
  return {
    id,
    name,
    position_x: x,
    position_y: y,
    width,
    height,
  };
}

describe('buildBoardMap', () => {
  it('把同一区域的画板按行和 x 顺序输出', () => {
    const images = [
      image('C', 220, 0),
      image('A', 0, 0),
      image('B', 110, 0),
      image('D', 0, 120),
      image('E', 110, 120),
      image('F', 220, 120),
    ];

    const result = buildBoardMap(images, '测试项目', { gap: 50, tightGap: 50 });
    const section = result.report.split('## R1')[1]!;

    expect(result.boardCount).toBe(6);
    expect(result.sectionCount).toBe(1);
    expect(result.groupCount).toBe(1);
    expect(section).toContain('行 1（y=0）：「A」 (id-A) → 「B」 (id-B) → 「C」 (id-C)');
    expect(section).toContain('行 2（y=120）：「D」 (id-D) → 「E」 (id-E) → 「F」 (id-F)');
  });

  it('距离远的两组画板拆成不同区域，并按阅读顺序排列', () => {
    const images = [image('右', 1000, 0), image('左', 0, 0)];

    const result = buildBoardMap(images, '测试项目', { gap: 50, tightGap: 50 });

    expect(result.sectionCount).toBe(2);
    expect(result.report.indexOf('## R1 · 「左')).toBeLessThan(
      result.report.indexOf('## R2 · 「右'),
    );
  });

  it('可以用更小的 tightGap 在同一区域内再分邻近组', () => {
    const images = [image('左', 0, 0), image('右', 150, 0)];

    const result = buildBoardMap(images, '测试项目', { gap: 120, tightGap: 40 });

    expect(result.sectionCount).toBe(1);
    expect(result.groupCount).toBe(2);
    expect(result.report).toContain('### R1-G1');
    expect(result.report).toContain('### R1-G2');
  });

  it('多数名称共享前缀时用多数前缀作为标签', () => {
    const images = [
      image('合作医院-已申请', 0, 0),
      image('合作医院-已完成', 110, 0),
      image('合作医院-申请阅片', 220, 0),
      image('合作医院-信息详情', 330, 0),
      image('合作医院-阅片详情', 440, 0),
      image('头像', 550, 0, 40, 40),
    ];

    const result = buildBoardMap(images, '测试项目', { gap: 50, tightGap: 50 });

    expect(result.report).toContain('## R1 · 「合作医院」');
  });

  it('解码画板名里的 HTML 实体', () => {
    const result = buildBoardMap([image('A&#x2F;B', 0, 0, 100, 100, 'image-id')], '测试项目', {
      gap: 50,
    });

    expect(result.report).toContain('A/B');
    expect(result.report).not.toContain('&#x2F;');
  });

  it('缺少位置或尺寸的画板单独列在未定位区', () => {
    const images = [image('正常', 0, 0), { id: 'bad', name: '缺位置' } as ImageSummary];

    const result = buildBoardMap(images, '测试项目', { gap: 50 });

    expect(result.unpositionedCount).toBe(1);
    expect(result.report).toContain('## 未定位画板 · 1');
    expect(result.report).toContain('- 「缺位置」 (bad)');
  });

  it('默认在画板名后附 image_id', () => {
    const result = buildBoardMap([image('首页', 0, 0)], '测试项目', { gap: 50 });

    expect(result.report).toContain('「首页」 (id-首页)');
  });

  it('search 命中画板时返回整个区域', () => {
    const images = [image('登录页', 0, 0), image('首页', 110, 0), image('详情页', 0, 120)];

    const result = buildBoardMap(images, '测试项目', { gap: 50, search: '登录' });

    expect(result.boardCount).toBe(3);
    expect(result.sectionCount).toBe(1);
    expect(result.report).toContain('「登录页」');
    expect(result.report).toContain('「首页」');
    expect(result.report).toContain('「详情页」');
  });

  it('search 只返回命中区域，但保留原始区域编号', () => {
    const images = [image('一', 0, 0), image('二', 1000, 0), image('三', 2000, 0)];

    const result = buildBoardMap(images, '测试项目', { gap: 50, search: '二' });

    expect(result.report).toContain('## R2 · 「二」');
    expect(result.report).not.toContain('## R1 ·');
    expect(result.report).not.toContain('## R3 ·');
  });

  it('search 也匹配 image_id', () => {
    const images = [image('登录页', 0, 0, 100, 100, 'image-123')];

    const result = buildBoardMap(images, '测试项目', { gap: 50, search: 'image-123' });

    expect(result.boardCount).toBe(1);
    expect(result.report).toContain('「登录页」 (image-123)');
  });
});
