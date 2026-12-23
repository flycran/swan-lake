import { z } from 'zod/v4';

export type CropUnit = 'px' | 'percent';

export interface CropLength {
  value: number;
  unit: CropUnit;
}

export interface CropInput {
  x: CropLength;
  y: CropLength;
  width: CropLength;
  height: CropLength;
}

export interface ParseCropLengthOptions {
  /** 错误信息中的字段名，如 x / width */
  label: string;
  /** 宽高必须为正数 */
  positive?: boolean;
}

/** 裁剪长度的合法写法：数字（按 px）、"10px" 或 "10%"。运行期解析与 JSON Schema pattern 共用 */
const CSS_LENGTH = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))([pP][xX]|%)$/;

function describeRaw(raw: number | string): string {
  return typeof raw === 'number' ? String(raw) : `"${raw}"`;
}

/**
 * 解析 CSS 风格的裁剪长度：
 * - 数字按 px；
 * - "10px" 按 px；
 * - "10%" 按 0-100 百分比，内部保留数值与单位，等拿到参照尺寸再换算。
 *
 * 其它字符串（如 "abc"、"10em"、"10 %"、"10"）一律拒绝。
 */
export function parseCropLength(
  raw: number | string,
  options: ParseCropLengthOptions,
): { ok: true; length: CropLength } | { ok: false; message: string } {
  let value: number;
  let unit: CropUnit;

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { ok: false, message: `${options.label} 必须是有限的数字` };
    }
    value = raw;
    unit = 'px';
  } else {
    const match = CSS_LENGTH.exec(raw);
    if (!match) {
      return {
        ok: false,
        message: `${options.label} 无法解析 ${describeRaw(raw)}：只支持数字（按 px）、"10px" 或 "10%"（0-100 百分比）`,
      };
    }
    value = Number(match[1]);
    if (!Number.isFinite(value)) {
      return {
        ok: false,
        message: `${options.label} 超出可表示范围：${describeRaw(raw)}`,
      };
    }
    unit = match[2] === '%' ? 'percent' : 'px';
  }

  if (options.positive && value <= 0) {
    return { ok: false, message: `${options.label} 必须为正数，收到 ${describeRaw(raw)}` };
  }
  if (unit === 'percent' && (value < 0 || value > 100)) {
    return {
      ok: false,
      message: `${options.label} 的百分比必须在 0-100 之间，收到 ${describeRaw(raw)}`,
    };
  }

  return { ok: true, length: { value, unit } };
}

function cropLengthSchema(options: { label: string; positive?: boolean; description: string }) {
  return z
    .union([
      z.number().finite(),
      z
        .string()
        .regex(
          CSS_LENGTH,
          `${options.label} 无法解析：只支持数字（按 px）、"10px" 或 "10%"（0-100 百分比）`,
        ),
    ])
    .transform((raw, ctx): CropLength => {
      const parsed = parseCropLength(raw, options);
      if (!parsed.ok) {
        ctx.addIssue({ code: 'custom', message: parsed.message });
        return z.NEVER;
      }
      return parsed.length;
    })
    .describe(options.description);
}

const xDescription = '水平坐标。数字按 px；"10px" 按 px；"10%" 按参照宽度百分比（0-100）。默认 0';
const yDescription = '垂直坐标。数字按 px；"10px" 按 px；"10%" 按参照高度百分比（0-100）。默认 0';
const widthDescription = '宽度。数字按 px；"10px" 按 px；"10%" 按参照宽度百分比（0-100）。必须为正';
const heightDescription =
  '高度。数字按 px；"10px" 按 px；"10%" 按参照高度百分比（0-100）。必须为正';

/**
 * design_crop、screenshot_crop、ignore_regions 共用的裁剪框 schema。
 * x/y/width/height 接受数字（按 px）、"10px" 或 "10%"（0-100 百分比）。
 */
export const cropSchema = z
  .object({
    x: cropLengthSchema({ label: 'x', description: xDescription }).optional(),
    y: cropLengthSchema({ label: 'y', description: yDescription }).optional(),
    width: cropLengthSchema({ label: 'width', positive: true, description: widthDescription }),
    height: cropLengthSchema({ label: 'height', positive: true, description: heightDescription }),
  })
  .transform(
    (crop): CropInput => ({
      x: crop.x ?? { value: 0, unit: 'px' },
      y: crop.y ?? { value: 0, unit: 'px' },
      width: crop.width,
      height: crop.height,
    }),
  )
  .describe(
    '裁剪框：x/y/width/height 支持数字（px）、"10px"（px）或 "10%"（0-100 百分比）。x/y 默认 0',
  );
