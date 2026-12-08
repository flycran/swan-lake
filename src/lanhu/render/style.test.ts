import { describe, expect, it } from 'vitest';
import figmaJson from '../../../mocks/figma_json.json';
import { convertDesignSource } from '../design/convert';
import type { SketchNodeInfo } from '../design/model';
import { convertNodeStyle } from './style';

describe('convertNodeStyle测试', () => {
  const sd = convertDesignSource(figmaJson, 'd2c-figma');
  it('冒烟测试 %#', (info) => {
    for (const info of sd.info) {
      expect(() => {
        const output = convertNodeStyle(info);
        void output;
      }).not.toThrow();
    }
  });
});

describe('convertBlur（官方 getBlurInfo 语义）', () => {
  const styleOf = (blur: SketchNodeInfo['blur']) => convertNodeStyle({ blur }).style;

  it('对象 + blurType=3 → backdrop-filter', () => {
    expect(styleOf({ radius: 8, blurType: 3 })).toEqual({
      'backdrop-filter': 'blur(8px)',
    });
  });

  it.each([0, 1, 2])('对象 + blurType=%i → filter', (blurType) => {
    expect(styleOf({ radius: 8, blurType })).toEqual({ filter: 'blur(8px)' });
  });

  it('数组 + 首个高斯 → filter（d2c 数组路径回归）', () => {
    expect(
      styleOf([
        { radius: 4, type: '背景模糊' },
        { radius: 6, type: '高斯模糊' },
      ]),
    ).toEqual({ filter: 'blur(6px)' });
  });

  it('数组 + 只有背景模糊 → 无输出', () => {
    const result = convertNodeStyle({ blur: [{ radius: 4, type: '背景模糊' }] });
    expect(result.style).toEqual({});
    expect(result.unrepresented).toContain(
      '背景模糊：数组形态路径不输出（对象形态 blurType===3 才走 backdrop-filter）',
    );
  });

  it('无 blur → 无输出', () => {
    expect(convertNodeStyle({}).style).toEqual({});
  });

  it('radius 缺失 → 不输出 blur(undefinedpx)', () => {
    expect(styleOf({ blurType: 3 })).toEqual({});
    expect(styleOf([{ type: '高斯模糊' }])).toEqual({});
  });
});
