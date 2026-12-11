import { describe, expect, it } from 'bun:test';
import { parseImagesPayload } from './images-payload';

describe('parseImagesPayload', () => {
  it('解析 /api/project/images 完整响应', () => {
    const payload = {
      code: '00000',
      msg: 'success',
      data: {
        id: 'project-1',
        name: '眼视光',
        images: [
          {
            id: 'a',
            name: '01 · 首页',
            type: 'image',
            sub_type: '',
            position_x: 0,
            position_y: 10,
            width: 187.5,
            height: 406,
          },
          {
            id: 'b',
            name: '02 · 我的',
            type: 'image',
            sub_type: '',
            position_x: 200,
            position_y: 10,
            width: 187.5,
            height: 406,
          },
        ],
      },
    };

    expect(parseImagesPayload(JSON.stringify(payload))).toEqual({
      name: '眼视光',
      items: [
        { id: 'a', name: '01 · 首页', x: 0, y: 10, w: 187.5, h: 406 },
        { id: 'b', name: '02 · 我的', x: 200, y: 10, w: 187.5, h: 406 },
      ],
    });
  });

  it('解析 images 数组', () => {
    const payload = [
      { id: 'a', name: 'A', position_x: 0, position_y: 0, width: 100, height: 100 },
      { id: 'b', name: 'B', position_x: 100, position_y: 0, width: 100, height: 100 },
    ];
    expect(parseImagesPayload(JSON.stringify(payload))).toEqual({
      name: 'images 响应',
      items: [
        { id: 'a', name: 'A', x: 0, y: 0, w: 100, h: 100 },
        { id: 'b', name: 'B', x: 100, y: 0, w: 100, h: 100 },
      ],
    });
  });

  it('解析 data.images', () => {
    const payload = {
      data: {
        images: [{ id: 'a', position_x: 5, position_y: 6, width: 7, height: 8 }],
      },
    };
    expect(parseImagesPayload(JSON.stringify(payload))).toEqual({
      name: 'images 响应',
      items: [{ id: 'a', x: 5, y: 6, w: 7, h: 8 }],
    });
  });

  it('解析 playground 的 { name, items }', () => {
    const payload = {
      name: '我的案例',
      items: [{ id: 'a', x: 0, y: 0, w: 100, h: 100 }],
    };
    expect(parseImagesPayload(JSON.stringify(payload))).toEqual({
      name: '我的案例',
      items: [{ id: 'a', x: 0, y: 0, w: 100, h: 100 }],
    });
  });

  it('没有 images 数组时抛错', () => {
    expect(() => parseImagesPayload('{"data":{}}')).toThrow('没有找到 images 数组');
  });
});
