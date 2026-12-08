/**
 * 内部模型节点 → 标注样式（kebab-case CSS 属性字典）。
 *
 * 语义逐条对齐蓝湖 inspect 页（chunk inspect.61333967.js，webcrack 拆包模块 Lo9p.js）的
 * Web 代码面板：webPlCode / webPlFontCode / getBlurInfo / vectorXDandSKtoCSSDeg /
 * getFontWeight / colorFormat / getModel。凡官方留空（如 text-align）或官方
 * 依赖非标准字段（shadowWebCalc 等运行时增强）的项同样留空，不做自有发挥；
 * 无法表达或数据缺失的项记入 unrepresented。
 */
import type {
  SketchBlur,
  SketchColor,
  SketchFont,
  SketchGradient,
  SketchNodeInfo,
  SketchTextStyle,
  SketchVarName,
} from '../design/model';
import {
  radiusTokenBindings,
  type TokenValueFormatters,
  tokenDeclarations,
  tokenReference,
} from './tokens';

export interface NodeStyleResult {
  /** CSS 属性字典；值为拼接后的字符串（数值带单位）或数字（opacity） */
  style: Record<string, string | number>;
  /** 官方语义下无法表达、或内部模型本身缺数据的项 */
  unrepresented: string[];
  /** 富文本 run 级样式，对应官方 fontsCode；单一样式的文本为空数组 */
  textRuns: Record<string, string | number>[];
}

export interface StyleOptions {
  /**
   * 官方 resoluscale：设计稿倍数（UI 可切 1x/2x），数值统一除以它输出 CSS px。
   * 蓝湖按用户选择传入，这里默认 1（按源尺寸输出）。
   */
  scale?: number;
  /**
   * 预览布局：虚拟 DOM 层沿层树解算好的相对定位。
   * 官方 Web 代码面板不输出定位，缺省时不计入 style。
   */
  layout?: NodeLayout;
  /**
   * 将 token 绑定值输出为 `var(--token)` 引用，并省略节点内的 token 声明。
   * 变量声明由 `buildVirtualDOM` 收集后挂到文档的 `<style>` 上。
   */
  cssVars?: boolean;
}

/**
 * 预览布局：相对最近父级原点的定位结果。
 * 根节点（画板）为 relative 包含块，其余节点以 absolute + 相对偏移落位。
 */
export type NodeLayout =
  | { position: 'relative' }
  | { position: 'absolute'; left: number; top: number };

type StyleMap = Record<string, string | number>;

/** 官方 getFontWeight 的字重后缀表（Lo9p.js data.fontWeightList，顺序无关） */
const FONT_WEIGHT_LIST: Array<{ name: string; realName: string; num: number | 'bold' }> = [
  { name: 'black', realName: 'Black', num: 900 },
  { name: 'heavy', realName: 'Heavy', num: 800 },
  { name: 'extrabold', realName: 'Extra-bold', num: 800 },
  { name: 'ultrabold', realName: 'Ultra Bold', num: 800 },
  { name: 'bold', realName: 'Bold', num: 'bold' },
  { name: 'semibold', realName: 'Semi-Bold', num: 600 },
  { name: 'demibold', realName: 'Demi-Bold', num: 600 },
  { name: 'medium', realName: 'Medium', num: 500 },
  { name: 'regular', realName: 'Regular', num: 400 },
  { name: 'normal', realName: 'Normal', num: 400 },
  { name: 'light', realName: 'Light', num: 300 },
  { name: 'hairline', realName: 'Hairline', num: 100 },
  { name: 'thin', realName: 'Thin', num: 100 },
  { name: 'ultralight', realName: 'Ultra-Light', num: 200 },
  { name: 'extralight', realName: 'Extra-Light', num: 200 },
];

function getFontWeight(suffix: string): string | number {
  const lower = suffix.toLowerCase();
  for (const entry of FONT_WEIGHT_LIST) {
    if (lower === entry.name || lower === entry.realName.toLowerCase()) return entry.num;
  }
  return 'normal';
}

/**
 * 官方 vectorXDandSKtoCSSDeg：acos 公式取整。与 atan2(dx,-dy) 数学等价，
 * 照抄原实现以保持取整行为一致。
 */
function gradientDeg(from: SketchGradient['from'], to: SketchGradient['to']): number {
  const dx = (to?.x ?? 0) - (from?.x ?? 0);
  const dy = (to?.y ?? 0) - (from?.y ?? 0);
  const sinY = dy / Math.sqrt(dx * dx + dy * dy);
  const deg = (Math.acos(sinY) * 180) / Math.PI;
  const base = dx > 0 ? 360 - deg : deg;
  const rotated = base + 180 > 360 ? base + 180 - 360 : base + 180;
  return Math.round(rotated);
}

/** 官方 colorFormat：不透明色输出大写 HEX，半透明输出紧凑 rgba（alpha 四位小数去尾零） */
function colorFormat(color: SketchColor): string {
  const r = Math.round(color.r);
  const g = Math.round(color.g);
  const b = Math.round(color.b);
  if (color.a === 1) {
    const hex = (channel: number): string => channel.toString(16).padStart(2, '0').toUpperCase();
    return `#${hex(r)}${hex(g)}${hex(b)}`;
  }
  const alpha = color.a > 0 && color.a < 1 ? Number(color.a.toFixed(4)) : color.a;
  return `rgba(${r},${g},${b},${alpha})`;
}

/** 官方 getModel：0/falsy 返回字符串 "0"；rem 模式保留两位，否则取整；统一除以 scale */
function makeGetModel(scale: number) {
  return (value: number | undefined, rem: boolean): string | number => {
    if (!value) return '0';
    if (rem) return Math.round((value / scale) * 100) / 100;
    return Math.round(value / scale);
  };
}

/** 官方 getDem：默认 px，rpx 模式单位不同；rem 布尔决定数值精度 */
function unitSuffix(unit: 'px' | 'rem' | 'rpx'): { dem: string; rem: boolean } {
  if (unit === 'rem') return { dem: 'rem', rem: true };
  if (unit === 'rpx') return { dem: 'rpx', rem: false };
  return { dem: 'px', rem: false };
}

interface Ctx {
  model: (value: number | undefined, rem?: boolean) => string | number;
  dem: string;
  rem: boolean;
  /** token 绑定 → `var(--token)`；未启用 cssVars 或没有绑定时返回 undefined */
  ref: (...bindings: SketchVarName[]) => string | undefined;
  /** 有 token 绑定则用变量引用，否则用原值 */
  value: (raw: string, ...bindings: SketchVarName[]) => string;
}

/** 与 convertNodeStyle 共用的格式化上下文 */
function createCtx(options: StyleOptions = {}): Ctx {
  const scale = options.scale ?? 1;
  const ref: Ctx['ref'] = options.cssVars ? tokenReference : () => undefined;
  return {
    model: (value, rem = false) => makeGetModel(scale)(value, rem),
    dem: 'px',
    rem: false,
    ref,
    value: (raw, ...bindings) => ref(...bindings) ?? raw,
  };
}

/** 与 convertNodeStyle 共用同一套格式化规则，供整图 token 收集使用 */
export function tokenFormatters(options: StyleOptions = {}): TokenValueFormatters {
  const model = makeGetModel(options.scale ?? 1);
  return {
    length: (value) => `${model(value, false)}px`,
    color: colorFormat,
  };
}

function convertGradientStopsText(gradient: SketchGradient, ctx: Ctx): string {
  return gradient.colorStops
    .map((stop, index) => {
      const color = ctx.value(colorFormat(stop.color), stop._varColorName);
      const piece = `${color} ${Math.round(stop.position * 100)}%`;
      return index + 1 === gradient.colorStops.length ? piece : `${piece}, `;
    })
    .join('');
}

/** 形状填充：官方把非 color 一律按 linear-gradient 输出（radial 也不例外），stops 颜色在前 */
function convertShapeBackground(fills: NonNullable<SketchNodeInfo['fills']>, ctx: Ctx): string {
  let background = '';
  for (const fill of fills) {
    background = background ? `${background} ` : '';
    if (fill.type === 'color') {
      background += ctx.value(colorFormat(fill.color), fill._varColorName, fill.color.swatchName);
      continue;
    }
    if (background.includes('linear-gradient')) {
      background = `${background.trim()}, `;
    }
    background += `linear-gradient(${gradientDeg(fill.gradient.from, fill.gradient.to)}deg, `;
    background += convertGradientStopsText(fill.gradient, ctx);
    background += ')';
  }
  return background;
}

function convertBoxShadow(
  node: SketchNodeInfo,
  ctx: Ctx,
  unrepresented: string[],
): string | undefined {
  const shadows = node.shadow ?? [];
  if (shadows.length === 0) return undefined;
  let out = '';
  shadows.forEach((shadow, index) => {
    if (shadow.type === '内阴影') {
      out = index === 0 ? `inset ${out}` : `${out}inset `;
    }
    if (shadow.type !== '内阴影' && shadow.type !== '外阴影') {
      unrepresented.push(`未知阴影类型: ${shadow.type}`);
    }
    out += `${ctx.value(`${ctx.model(shadow.offsetX)}${ctx.dem}`, shadow._varShadowXName)} `;
    out += `${ctx.value(`${ctx.model(shadow.offsetY)}${ctx.dem}`, shadow._varShadowYName)} `;
    out += `${ctx.value(`${ctx.model(shadow.blurRadius)}${ctx.dem}`, shadow._varShadowBlurName)} `;
    out += `${ctx.value(`${ctx.model(shadow.spread)}${ctx.dem}`, shadow._varShadowSpreadName)} `;
    out += ctx.value(colorFormat(shadow.color), shadow._varColorName, shadow.color.swatchName);
    if (index + 1 !== shadows.length) out += ', ';
  });
  return out;
}

/** 官方只支持数组形态 radius（逐项空格连接，不折叠）；数字与未知形态记入 unrepresented */
function convertBorderRadius(
  node: SketchNodeInfo,
  ctx: Ctx,
  unrepresented: string[],
): string | undefined {
  const radius = node.radius;
  if (radius === undefined || radius === null) return undefined;
  let values: number[];
  if (typeof radius === 'number') {
    unrepresented.push('radius 为单值数字（官方代码路径仅处理数组），按数组语义输出单值');
    values = [radius];
  } else if (Array.isArray(radius) && radius.every((v) => typeof v === 'number')) {
    values = radius;
  } else {
    unrepresented.push(`radius 形态无法解析: ${JSON.stringify(radius)}`);
    return undefined;
  }
  const bindings = radiusTokenBindings(node);
  return values
    .map((value, index) => {
      const raw = `${ctx.model(value)}${ctx.dem}`;
      const binding = bindings[index];
      return binding ? ctx.value(raw, binding) : raw;
    })
    .join(' ');
}

function convertBorder(
  node: SketchNodeInfo,
  ctx: Ctx,
  unrepresented: string[],
): Record<string, string> {
  const borders = node.borders ?? [];
  if (borders.length === 0) return {};
  // 官方取最后一条边框（多边框时前面的是历史层），position（内/外边框）不参与输出
  const border = borders[borders.length - 1];
  if (!border) return {};
  const thicknessRaw = `${ctx.model(border.thickness)}${ctx.dem}`;
  const thickness = ctx.value(thicknessRaw, node._varBorderLeftName);

  // 官方非 color 边框恒输出无色 border，渐变子类型再追加 border-image
  if (border.type && border.type !== 'color') {
    const result: Record<string, string> = { border: `${thickness} solid` };
    if (border.type === 'gradient' && border.gradient) {
      if (border.gradient.type !== 'linear' && border.gradient.type !== 'radial') {
        unrepresented.push(`渐变边框类型 "${border.gradient.type}" 无 border-image 方案`);
        return result;
      }
      const colors = border.gradient.colorStops
        .map((stop) => ctx.value(colorFormat(stop.color), stop._varColorName))
        .join(', ');
      const image =
        border.gradient.type === 'linear'
          ? `linear-gradient(${gradientDeg(border.gradient.from, border.gradient.to)}deg, ${colors})`
          : `radial-gradient(circle, ${colors})`;
      result['border-image'] = `${image} ${thickness} ${thickness}`;
    }
    return result;
  }
  if (border.type === 'color' && border.color) {
    const color = ctx.value(
      colorFormat(border.color),
      border._varColorName,
      border.color.swatchName,
    );
    return { border: `${thickness} solid ${color}` };
  }
  return {};
}

/**
 * 官方 getBlurInfo（Lo9p.js:574-588）的逐行等价实现：
 * - 数组形态（d2c 转换结果）取首个 type === "高斯模糊"，取不到则不输出；
 *   数组里的背景模糊不参与输出；
 * - 非数组对象（Sketch 直通文档）按 blurType === 3 输出 backdrop-filter，其余 filter；
 * - 两条路径统一输出 `blur(radius px)`，radius 原值不缩放。
 *
 * 与官方的唯一差异：官方在 radius 缺失时直接拼出 `blur(undefinedpx)`，
 * 这里沿用既有防御性处理，不输出该声明。
 */
function convertBlur(
  node: SketchNodeInfo,
  ctx: Ctx,
  unrepresented: string[],
): Record<string, string> {
  const blur = node.blur;
  if (!blur) return {};

  let property = 'filter';
  let target: SketchBlur;
  if (Array.isArray(blur)) {
    if (blur.length === 0) return {};
    const gaussian = blur.filter((item) => item.type === '高斯模糊')[0];
    if (!gaussian) {
      if (blur.some((item) => item.type === '背景模糊')) {
        unrepresented.push(
          '背景模糊：数组形态路径不输出（对象形态 blurType===3 才走 backdrop-filter）',
        );
      }
      return {};
    }
    target = gaussian;
  } else {
    if (blur.blurType === 3) property = 'backdrop-filter';
    target = blur;
  }
  if (target.radius === undefined) return {};
  return { [property]: ctx.value(`blur(${target.radius}px)`, target.swatchName) };
}

/** 字体名双段输出，字重后缀剥离后两段相同："Roboto-Medium" → "Roboto, Roboto"；"PingFangSC" → "PingFang SC" */
function convertFontFamily(fontName: string | undefined): string | undefined {
  if (!fontName) return undefined;
  // 官方 replace('.', '') 只去第一个点
  let family = fontName.replace('.', '');
  const dash = family.lastIndexOf('-');
  if (dash > -1) {
    family = family.substring(0, dash);
    if (family === 'PingFangSC') {
      family = `${family.substring(0, family.length - 2)} ${family.substring(family.length - 2)}`;
    }
    return `${family}, ${family}`;
  }
  return family;
}

function convertFontWeight(
  fontName: string | undefined,
  d2cWeight: SketchFont['d2cFontWeight'],
): string | number | undefined {
  if (!fontName || !fontName.includes('-')) return undefined;
  // 官方 `d2cFontWeight || getFontWeight(后缀)`：数值优先，其余链路回退字体名后缀查表
  if (typeof d2cWeight === 'number' && d2cWeight > 0) return d2cWeight;
  return getFontWeight(fontName.substring(fontName.lastIndexOf('-') + 1));
}

const TEXT_TRANSFORM: Record<number, string> = { 0: 'none', 1: 'uppercase', 2: 'lowercase' };

/**
 * 文本样式（官方 webPlFontCode）。入参拆成字段而非整节点，供顶层快照与富文本 run
 * 两条路径复用（官方 onlyFont 模式同样复用此逻辑）。
 */
function convertTextStyles(
  font: {
    font?: string;
    size?: number;
    line?: number;
    spacing?: number;
    color: SketchFont['color'];
    align?: string;
    transform?: number;
    style?: string;
    _varColorName?: SketchVarName;
    _varFontSizeName?: SketchVarName;
    _varLineHeightName?: SketchVarName;
    _varLetterSpacingName?: SketchVarName;
  },
  d2cWeight: SketchFont['d2cFontWeight'],
  ctx: Ctx,
): StyleMap {
  const style: StyleMap = {};
  const fontName = font.font;
  const family = convertFontFamily(fontName);
  if (family) style['font-family'] = family;
  if (font.size) {
    style['font-size'] = ctx.value(`${ctx.model(font.size)}${ctx.dem}`, font._varFontSizeName);
  }
  const weight = convertFontWeight(fontName, d2cWeight);
  if (weight !== undefined) style['font-weight'] = weight;
  if (!Array.isArray(font.color) && font.color) {
    style['color'] = ctx.value(colorFormat(font.color), font._varColorName, font.color.swatchName);
  }
  if (font.line) {
    style['line-height'] = ctx.value(`${ctx.model(font.line)}${ctx.dem}`, font._varLineHeightName);
  }
  // 官方 letter-spacing：parseInt 取整且恒 px，不随 scale 缩放，仅正值输出
  const spacing = Number.parseInt(String(font.spacing ?? ''), 10);
  if (spacing > 0) {
    style['letter-spacing'] = ctx.value(`${spacing}px`, font._varLetterSpacingName);
  }
  if (font.align) style['text-align'] = font.align;
  // 官方 font-style / text-transform 恒输出，无对应数据时取默认值
  style['font-style'] = font.style === 'italic' ? 'italic' : 'normal';
  style['text-transform'] = TEXT_TRANSFORM[font.transform ?? 0] ?? 'none';
  return style;
}

/** 文本节点的阴影/边框/填充走文本专属属性（官方 webPlFontCode 内的处理） */
function convertTextExtras(node: SketchNodeInfo, ctx: Ctx): StyleMap {
  const style: StyleMap = {};

  const shadows = node.shadow ?? [];
  if (shadows.length > 0) {
    // text-shadow 无 spread，仅三段偏移/模糊 + 颜色
    const parts = shadows.map((shadow) => {
      const x = ctx.value(`${ctx.model(shadow.offsetX)}px`, shadow._varShadowXName);
      const y = ctx.value(`${ctx.model(shadow.offsetY)}px`, shadow._varShadowYName);
      const blur = ctx.value(`${ctx.model(shadow.blurRadius)}px`, shadow._varShadowBlurName);
      const color = ctx.value(
        colorFormat(shadow.color),
        shadow._varColorName,
        shadow.color.swatchName,
      );
      return `${x} ${y} ${blur} ${color}`;
    });
    style['text-shadow'] = parts.join(', ');
  }

  const borders = node.borders ?? [];
  const last = borders[borders.length - 1];
  if (last?.type === 'color' && last.color) {
    const thickness = ctx.value(`${ctx.model(last.thickness)}px`, node._varBorderLeftName);
    const color = ctx.value(colorFormat(last.color), last._varColorName, last.color.swatchName);
    style['text-stroke'] = `${thickness} ${color}`;
  }

  const gradientPieces: string[] = [];
  for (const fill of node.fills ?? []) {
    if (fill.type === 'gradient') {
      // 文本路径保留渐变类型前缀（radial-gradient 等），与形状路径不同
      const stops = fill.gradient.colorStops
        .map((stop) => {
          const color = ctx.value(colorFormat(stop.color), stop._varColorName);
          return `${color} ${Math.round(stop.position * 100)}%`;
        })
        .join(', ');
      gradientPieces.push(
        `${fill.gradient.type}-gradient(${gradientDeg(fill.gradient.from, fill.gradient.to)}deg, ${stops})`,
      );
    } else if (fill.type === 'color') {
      style['color'] = ctx.value(
        colorFormat(fill.color),
        fill._varColorName,
        fill.color.swatchName,
      );
    }
  }
  if (gradientPieces.length > 0) style['background'] = gradientPieces.join(', ');
  return style;
}

function convertTextRuns(font: SketchFont, ctx: Ctx): StyleMap[] {
  const runs = font.styles ?? [];
  if (runs.length <= 1) return [];
  // 官方 run 级的 d2cFontWeight 读取落在字符串属性上恒 undefined，实际只有字体名后缀查表
  return runs.map((run: SketchTextStyle) => convertTextStyles(run, undefined, ctx));
}

/** 富文本 run 级样式：一段一份，供虚拟 DOM 为每段生成独立 text 节点；不含布局声明 */
export function convertTextRunStyles(
  font: SketchFont,
  options: Pick<StyleOptions, 'scale' | 'cssVars'> = {},
): Array<Record<string, string | number>> {
  // 段元素会继承父级首段样式：字距为 0 时也须显式声明，避免拿到首段的正字距
  return convertTextRuns(font, createCtx(options)).map((style) =>
    'letter-spacing' in style ? style : { ...style, 'letter-spacing': '0px' },
  );
}

export function convertNodeStyle(
  node: SketchNodeInfo,
  options: StyleOptions = {},
): NodeStyleResult {
  const result: NodeStyleResult = { style: {}, unrepresented: [], textRuns: [] };
  const ctx = createCtx(options);
  const style = result.style;

  if (node.width !== undefined) {
    style['width'] = ctx.value(`${ctx.model(node.width)}${ctx.dem}`, node._varWidthName);
  }
  if (node.height !== undefined) {
    style['height'] = ctx.value(`${ctx.model(node.height)}${ctx.dem}`, node._varHeightName);
  }

  // 定位由虚拟 DOM 层解算后传入，偏移保持设计稿原值（与预览底图同一坐标系）
  const { layout } = options;
  if (layout) {
    style['position'] = layout.position;
    if (layout.position === 'absolute') {
      style['transform'] = `translate(${layout.left}px, ${layout.top}px)`;
    }
  }

  const radius = convertBorderRadius(node, ctx, result.unrepresented);
  if (radius) style['border-radius'] = radius;

  // 官方 webPlCode（Lo9p.js:520-531）仅 shape（或无类型）把 fills 写入 background；
  // text 节点的填充由文本专属路径输出 color/background，避免与字体色同源双写
  if (!node.font && node.fills && node.fills.length > 0) {
    style['background'] = convertShapeBackground(node.fills, ctx);
  }

  if (node.image?.imageUrl) {
    // 官方代码面板不输出图片节点的 CSS（切图走下载），此字段为本工具的扩展
    style['background-image'] = `url(${node.image.imageUrl})`;
    style['background-size'] = '100% 100%';
  }

  const boxShadow = convertBoxShadow(node, ctx, result.unrepresented);
  if (boxShadow) style['box-shadow'] = boxShadow;

  // 官方 truthy 且 ≠100 才输出（1 与 0 都省略）
  if (node.opacity !== undefined) {
    const opacity = Number(node.opacity) / 100;
    if (opacity && opacity !== 1) {
      style['opacity'] = ctx.ref(node._varOpacityName) ?? opacity;
    }
  }

  Object.assign(style, convertBorder(node, ctx, result.unrepresented));
  Object.assign(style, convertBlur(node, ctx, result.unrepresented));

  if (node.font) {
    Object.assign(
      style,
      // 顶层快照的 font-style 取首个 run（官方 font 对象本身不带 style）
      convertTextStyles(
        { ...node.font, style: node.font.styles[0]?.style },
        node.font.d2cFontWeight,
        ctx,
      ),
    );
    Object.assign(style, convertTextExtras(node, ctx));
    result.textRuns = convertTextRuns(node.font, ctx);
  }

  // 默认把 token 作为 CSS 自定义属性旁支输出；cssVars 模式下改为 var() 引用，
  // 变量声明统一挂在文档的 <style> 上，避免每个元素重复声明。
  if (!options.cssVars) {
    Object.assign(style, tokenDeclarations(node, tokenFormatters(options)));
  }
  return result;
}
