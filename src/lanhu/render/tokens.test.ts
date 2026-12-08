import { describe, expect, it } from 'vitest';
import type { SketchColor, SketchNodeInfo } from '../design/model';
import { tokenDeclarations } from './tokens';

const fmt = {
  length: (value: number | undefined) => `${value ?? 0}px`,
  color: (color: SketchColor) => color.value,
};

const color = (value: string, swatchName?: string): SketchColor => ({
  r: 0,
  g: 0,
  b: 0,
  a: 1,
  value,
  ...(swatchName === undefined ? {} : { swatchName }),
});

describe('token → CSS 自定义属性', () => {
  it('填充：绑定变量名与共享样式名都输出，非法字符归一为连字符', () => {
    const node: SketchNodeInfo = {
      fills: [
        { type: 'color', color: color('#182337', 'brand/ink'), _varColorName: 'text-primary' },
      ],
    };
    expect(tokenDeclarations(node, fmt)).toEqual({
      '--text-primary': '#182337',
      '--brand-ink': '#182337',
    });
  });

  it('渐变填充：逐 stop 取其变量名', () => {
    const node: SketchNodeInfo = {
      fills: [
        {
          type: 'gradient',
          gradient: {
            type: 'linear',
            colorStops: [
              { position: 0, color: color('#FF0000'), _varColorName: 'grad/start' },
              { position: 1, color: color('#0000FF'), _varColorName: 'grad/end' },
            ],
          },
        },
      ],
    };
    expect(tokenDeclarations(node, fmt)).toEqual({
      '--grad-start': '#FF0000',
      '--grad-end': '#0000FF',
    });
  });

  it('节点级槽位：尺寸、透明度、圆角按位对应', () => {
    const node: SketchNodeInfo = {
      width: 100,
      height: 40,
      opacity: '50',
      radius: [4, 4, 8, 8],
      _varWidthName: 'size/w',
      _varHeightName: 'size/h',
      _varOpacityName: 'opacity/half',
      _varCornerName: 'radius/tl radius/tr radius/br radius/bl',
    };
    expect(tokenDeclarations(node, fmt)).toEqual({
      '--size-w': '100px',
      '--size-h': '40px',
      '--opacity-half': '0.5',
      '--radius-tl': '4px',
      '--radius-tr': '4px',
      '--radius-br': '8px',
      '--radius-bl': '8px',
    });
  });

  it('圆角变量数与圆角值数不一致时不输出（单 token 单值除外）', () => {
    const mismatch: SketchNodeInfo = {
      radius: [4, 8],
      _varCornerName: 'radius/tl radius/tr radius/br radius/bl',
    };
    expect(tokenDeclarations(mismatch, fmt)).toEqual({});

    const single: SketchNodeInfo = { radius: [6], _varCornerName: 'radius/all' };
    expect(tokenDeclarations(single, fmt)).toEqual({ '--radius-all': '6px' });
  });

  it('边框与阴影：颜色及各偏移槽位', () => {
    const node: SketchNodeInfo = {
      borders: [
        { type: 'color', thickness: 1, color: color('#E4E7ED'), _varColorName: 'border/base' },
      ],
      shadow: [
        {
          type: '外阴影',
          color: color('#00000033'),
          offsetX: 0,
          offsetY: 2,
          blurRadius: 4,
          spread: 0,
          _varColorName: 'shadow/color',
          _varShadowXName: 'shadow/x',
          _varShadowYName: 'shadow/y',
          _varShadowBlurName: 'shadow/blur',
          _varShadowSpreadName: 'shadow/spread',
        },
      ],
      _varBorderLeftName: 'border/width',
    };
    expect(tokenDeclarations(node, fmt)).toEqual({
      '--border-base': '#E4E7ED',
      '--shadow-color': '#00000033',
      '--shadow-x': '0px',
      '--shadow-y': '2px',
      '--shadow-blur': '4px',
      '--shadow-spread': '0px',
      '--border-width': '1px',
    });
  });

  it('文本：颜色、字号、行高、字距、段距', () => {
    const node: SketchNodeInfo = {
      font: {
        color: color('#182337'),
        content: '标题',
        styles: [],
        size: 13,
        line: 20,
        spacing: 2,
        spacingPercent: null,
        transform: 0,
        paragraphSpacing: 8,
        _varColorName: 'text/color',
        _varFontSizeName: 'font/size',
        _varLineHeightName: 'font/line',
        _varLetterSpacingName: 'font/letter-spacing',
        _varParagraphSpacingName: 'font/paragraph-spacing',
      },
    };
    expect(tokenDeclarations(node, fmt)).toEqual({
      '--text-color': '#182337',
      '--font-size': '13px',
      '--font-line': '20px',
      '--font-letter-spacing': '2px',
      '--font-paragraph-spacing': '8px',
    });
  });

  it('模糊：数组与对象两种形态都收集 token', () => {
    const arrayBlur: SketchNodeInfo = {
      blur: [{ radius: 4, type: '高斯模糊', swatchName: 'effect/array' }],
    };
    const objectBlur: SketchNodeInfo = {
      blur: { radius: 8, blurType: 3, swatchName: 'effect/object' },
    };
    expect(tokenDeclarations(arrayBlur, fmt)).toEqual({ '--effect-array': 'blur(4px)' });
    expect(tokenDeclarations(objectBlur, fmt)).toEqual({ '--effect-object': 'blur(8px)' });
  });

  it('无 token 的节点不产生声明', () => {
    const node: SketchNodeInfo = {
      width: 100,
      fills: [{ type: 'color', color: color('#FFFFFF'), _varColorName: null }],
    };
    expect(tokenDeclarations(node, fmt)).toEqual({});
  });
});
