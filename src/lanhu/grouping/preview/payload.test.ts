import { describe, expect, it } from 'vitest';
import { imageBackgroundColor, parseImagesPayload } from './payload';

const image = (overrides: Record<string, unknown> = {}) => ({
  id: 'a',
  name: 'A',
  position_x: 10,
  position_y: 20,
  width: 100,
  height: 50,
  url: '',
  type: '',
  sub_type: '',
  latest_version: '',
  layout_data: '',
  ...overrides,
});

describe('parseImagesPayload', () => {
  it('解析 /api/project/images 完整响应并保留名字/底图', () => {
    const parsed = parseImagesPayload(
      JSON.stringify({
        code: '00000',
        data: {
          name: 'demo',
          images: [
            image({ name: 'A &amp; B', url: 'https://alipic.lanhuapp.com/a.png', type: 'image' }),
          ],
        },
      }),
    );

    expect(parsed.name).toBe('demo');
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]).toMatchObject({
      id: 'a',
      name: 'A & B',
      position_x: 10,
      position_y: 20,
      width: 100,
      height: 50,
      url: 'https://alipic.lanhuapp.com/a.png',
      type: 'image',
    });
  });

  it('兼容 playground 的 x/y/w/h 字段', () => {
    const parsed = parseImagesPayload(
      JSON.stringify({
        name: 'ui',
        items: [{ id: 'n1', x: 1, y: 2, w: 30, h: 40, name: '按钮' }],
      }),
    );

    expect(parsed.name).toBe('ui');
    expect(parsed.items[0]).toMatchObject({
      id: 'n1',
      name: '按钮',
      position_x: 1,
      position_y: 2,
      width: 30,
      height: 40,
    });
  });

  it('从 layout_data 解析文字卡片背景色', () => {
    const parsed = parseImagesPayload(
      JSON.stringify([
        image({
          id: 'card',
          type: 'card',
          layout_data: '{"bgcolor":"#9BCAFF"}',
        }),
      ]),
    );

    expect(imageBackgroundColor(parsed.items[0]!)).toBe('#9BCAFF');
  });

  it('拒绝重复 id', () => {
    expect(() => parseImagesPayload(JSON.stringify([image(), image({ name: '另一个' })]))).toThrow(
      'id 重复',
    );
  });

  it('允许空 images 数组，便于从新建节点开始', () => {
    expect(parseImagesPayload('[]')).toEqual({ name: 'images', items: [] });
    expect(parseImagesPayload(JSON.stringify({ data: { images: [] } }))).toEqual({
      name: 'images',
      items: [],
    });
  });
});
