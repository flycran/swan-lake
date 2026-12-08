/**
 * 蓝湖设计源 JSON → 蓝湖内部模型（sketchPlugin 文档）。
 *
 * 源侧有 Figma / MasterGo / PS / XD / Sketch 五种形态，蓝湖前端为每种形态各有一个归一化
 * 入口，输出同一套内部模型供标注页消费。这里复刻其转换语义：`kind` 对应源形态，
 * 分支点很少（主要是 MasterGo 的字体字重、XD 的行高来源、PS-UXP 的层序翻转）。
 */

import type {
  SketchBlur,
  SketchBorder,
  SketchColor,
  SketchComponentData,
  SketchDocument,
  SketchFill,
  SketchFont,
  SketchGradient,
  SketchGradientStop,
  SketchNodeInfo,
  SketchShadow,
  SketchTextStyle,
  SketchVarName,
} from './model';

// —— 输入读取视图 ——
// 从转换器的读取点反推得出，随转换器一起改，不对外导出：上游 JSON 没有契约，
// 这些形状不构成任何外部承诺。

/** 变量绑定表。槽位按名字查找（color / strokes / cornerRadius / fontSize ...），故不枚举键 */
type SourceBindings = Record<string, unknown>;

interface SourceFrame {
  left?: number;
  top?: number;
  width?: number;
  height?: number;
}

/** 颜色双表示；type 声明浮点通道量纲：percentage 为 0..1，value 时已是 0..255 */
interface SourceColor {
  a?: number;
  r?: number;
  g?: number;
  b?: number;
  value?: string;
  type?: string;
  boundVariables?: SourceBindings;
}

/** 渐变；type 为数字枚举 0=linear / 1=radial / 2=angular / 3=diamond */
interface SourceGradient {
  type?: number;
  from?: { x?: number; y?: number };
  to?: { x?: number; y?: number };
  transform?: number[][];
  stops?: Array<{ color?: SourceColor; position?: number }>;
}

interface SourceFill {
  type?: string;
  color?: SourceColor;
  boundVariables?: SourceBindings;
  gradient?: SourceGradient;
}

interface SourceBorder {
  isEnabled?: boolean;
  width?: number;
  lineAlignment?: string;
  color?: SourceColor;
  gradient?: SourceGradient;
}

/** 阴影用 x/y/blur；Sketch 链路的 offsetX/offsetY/blurRadius 不读取 */
interface SourceShadow {
  isEnabled?: boolean;
  inset?: boolean;
  x?: number;
  y?: number;
  blur?: number;
  spread?: number;
  color?: SourceColor;
  boundVariables?: SourceBindings;
}

interface SourceBlur {
  isEnabled?: boolean;
  radius?: number;
  type?: string;
}

interface SourceStyle {
  isEnabled?: boolean;
  fills?: SourceFill[];
  borders?: SourceBorder[];
  shadows?: SourceShadow[];
  blurs?: SourceBlur[];
}

interface SourceFont {
  postScriptName?: string;
  name?: string;
  size?: number;
  fontWeight?: number;
  align?: string;
  verticalAlignment?: string;
  transform?: string;
  lineHeight?: { value?: number; unit?: string };
  letterSpacing?: { value?: number; unit?: string };
  underline?: number | boolean;
  linethrough?: boolean;
  italic?: boolean;
  lineSpacing?: number;
}

/** 富文本片段；区间由 from + length 界定（to 与 length 可能矛盾，不读取） */
interface SourceTextRun {
  from?: number;
  length?: number;
  content?: string;
  font?: SourceFont;
  color?: SourceColor;
  gradient?: SourceGradient;
}

interface SourceText {
  value?: string;
  /** 首个 run 的副本 */
  style?: SourceTextRun;
  styles?: SourceTextRun[];
}

interface SourceRadius {
  value?: number;
  topLeft?: number;
  topRight?: number;
  bottomRight?: number;
  bottomLeft?: number;
}

interface SourcePath {
  /** rect / ellipse 等基本形（当前源数据无贝塞尔 d 路径） */
  type?: string;
  frame?: SourceFrame;
  radius?: SourceRadius;
}

interface SourceLayer {
  name?: string;
  type?: string;
  id?: string;
  frame?: SourceFrame;
  realFrame?: SourceFrame;
  /** 2×3 仿射矩阵 [[a,c,tx],[b,d,ty]] */
  transform?: number[][];
  rotation?: number;
  /** 画板级圆角；层节点通常改从 paths[0].radius 取 */
  radius?: SourceRadius;
  style?: SourceStyle;
  text?: SourceText;
  boundVariables?: SourceBindings;
  visible?: boolean;
  opacity?: number;
  paths?: SourcePath[];
  origin?: string;
  componentName?: string;
  componentGroup?: string;
  componentProperties?: Record<string, unknown>;
  sharedStyle?: {
    fill?: { name?: string };
    text?: { name?: string };
    effects?: { name?: string };
    stroke?: { name?: string };
  };
  image?: { imageUrl?: string; svgUrl?: string };
  hasExportImage?: boolean;
  layers?: SourceLayer[];
  /** auto-layout 子项间距与内边距 */
  itemSpacing?: number;
  paddingLeft?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
}

interface SourceArtboard extends SourceLayer {
  layers: SourceLayer[];
  /** PS-UXP 链路用它决定层序 */
  documentMode?: string;
}

interface SourceMeta {
  device?: string;
  sliceScale?: number;
}

interface SourceDocument {
  meta?: SourceMeta;
  artboard?: SourceArtboard;
}

export type DesignSourceKind = 'd2c-figma' | 'd2c-master' | 'd2c-ps' | 'd2c-ps-uxp' | 'd2c-xd';

export interface ConvertOptions {
  /** 切图节点的子层是否展开输出；默认不展开 */
  expandD2cSliceChildren?: boolean;
}

/** 内部模型字段名，属于蓝湖私有约定，不可改名 */
const F_VAR_COLOR = '_varColorName';
const F_VAR_CORNER = '_varCornerName';
const F_VAR_OPACITY = '_varOpacityName';
const F_VAR_WIDTH = '_varWidthName';
const F_VAR_HEIGHT = '_varHeightName';
const F_VAR_SHADOW_X = '_varShadowXName';
const F_VAR_SHADOW_Y = '_varShadowYName';
const F_VAR_SHADOW_BLUR = '_varShadowBlurName';
const F_VAR_SHADOW_SPREAD = '_varShadowSpreadName';
const F_VAR_BORDER_LEFT = '_varBorderLeftName';
const F_VAR_FONT_SIZE = '_varFontSizeName';
const F_VAR_LINE_HEIGHT = '_varLineHeightName';
const F_VAR_LETTER_SPACING = '_varLetterSpacingName';
const F_VAR_PARAGRAPH_SPACING = '_varParagraphSpacingName';
const F_VAR_TEXT_CONTENT = '_varTextContentName';

/** 源 gradient.type 数字枚举 → 内部模型字符串 */
const GRADIENT_TYPE: Record<string, string> = {
  '0': 'linear',
  '1': 'radial',
  '2': 'angular',
  '3': 'diamond',
};

/** frame 类源类型三种写法都归一为 frame */
const FRAME_TYPE: Record<string, string> = {
  'artboard-group': 'frame',
  artboard: 'frame',
  framedGroupSection: 'frame',
};

const LAYER_TYPE: Record<string, string> = {
  shapeLayer: 'shape',
  groupLayer: 'layer-group',
  textLayer: 'text',
  bitmapLayer: 'bitmap',
  symbolMaster: 'shape',
  symbolInstence: 'shape',
  symbol: 'symbol',
  ...FRAME_TYPE,
};

const BORDER_POSITION: Record<string, string> = {
  inside: '内边框',
  center: '中心边框',
  outside: '外边框',
};

const VERTICAL_ALIGNMENT: Record<string, number> = { top: 0, center: 1, bottom: 2 };

const BLUR_TYPE: Record<string, string> = {
  Gaussian: '高斯模糊',
  Background: '背景模糊',
};

/** 参与切图判断的内部模型类型 */
const SLICE_CAPABLE_TYPES = ['bitmap', 'frame', 'layer-group'];

/** 具备切图语义的源形态 */
const SLICE_AWARE_KINDS = ['d2c-figma', 'd2c-master'];

const CORNER_SLOTS = ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'];

/** auto-layout 间距字段：源侧存在即原样透传 */
const LAYOUT_SPACING_FIELDS = [
  'itemSpacing',
  'paddingLeft',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
] as const;

/** MasterGo 链路把根画板固定为该 id，子层据此挂载 */
const MASTER_ROOT_ARTBOARD_ID = 'master-root-artboard';

/** MasterGo 层缺失 id 时的生成序号 */
let masterLayerIdSeq = 0;

type Rec = Record<string, unknown>;
type SpacingValue = { value?: number; unit?: string } | undefined;
type FontLike = Rec;

/** 递归冻结：模型产出后只读，防止运行时改写源数据（Object.freeze 本身是浅冻结） */
function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value as Rec)) deepFreeze(child);
  return value;
}

function asRecord(value: unknown): Rec {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : {};
}

function isPlainObjectValue(value: unknown): boolean {
  return Object.prototype.toString.call(value) === '[object Object]';
}

function mapLayerType(type: string | undefined): string | undefined {
  return type === undefined ? undefined : LAYER_TYPE[type];
}

function isXd(kind: string): boolean {
  return kind === 'd2c-xd';
}

/**
 * 变量槽位取值。单槽位既可能是单个绑定对象，也可能是绑定数组：
 * 数组长度 1 取首元素名字，否则输出名字数组。
 */
export function resolveVarName(bag: unknown, slot: string): SketchVarName {
  const value = asRecord(bag)[slot];
  if (Array.isArray(value)) {
    const names = value.map((item) => asRecord(item).name);
    return value.length === 1 ? (names[0] as SketchVarName) : (names as SketchVarName);
  }
  if (isPlainObjectValue(value)) return asRecord(value).name as SketchVarName;
  return null;
}

/** 源颜色 → 内部颜色。源浮点通道量纲由 type 声明：value 已是 0..255，其余乘 255 */
function convertColor(color: SourceColor | undefined): SketchColor {
  if (!color) {
    return { r: 0, g: 0, b: 0, a: 0, value: 'rgba(0, 0, 0, 0)' };
  }
  const asIs = color.type === 'value';
  return {
    r: asIs ? (color.r as number) : (color.r as number) * 255,
    g: asIs ? (color.g as number) : (color.g as number) * 255,
    b: asIs ? (color.b as number) : (color.b as number) * 255,
    a: color.a as number,
    value: color.value as string,
  };
}

function convertGradientStops(gradient: SourceFill['gradient']): SketchGradientStop[] {
  return (gradient?.stops ?? []).map((stop) => ({
    position: stop.position as number,
    color: convertColor(stop.color),
    [F_VAR_COLOR]: resolveVarName(stop.color?.boundVariables, 'color'),
  }));
}

function convertGradient(gradient: SourceFill['gradient']): SketchGradient {
  const result: SketchGradient = {
    type: GRADIENT_TYPE[String(gradient?.type)] as string,
    from: gradient?.from ?? { x: 0, y: 0 },
    to: gradient?.to as SketchGradient['to'],
    colorStops: convertGradientStops(gradient),
  };
  if (gradient?.transform) result.transform = gradient.transform;
  return result;
}

/** 文本渐变复用 fills 数组形态（与常规填充结构一致） */
function convertGradientToFills(holder: { gradient?: SourceFill['gradient'] }): SketchFill[] {
  return [{ type: 'gradient', gradient: convertGradient(holder.gradient) }];
}

/** 只保留 color / gradient 两类填充，其余（图片等）丢弃 */
function convertFills(fills: SourceFill[] | undefined): SketchFill[] {
  const out: SketchFill[] = [];
  for (const fill of fills ?? []) {
    if (fill.type === 'color') {
      out.push({
        type: 'color',
        color: convertColor(fill.color),
        [F_VAR_COLOR]: resolveVarName(fill.boundVariables, 'color'),
      });
    } else if (fill.type === 'gradient') {
      out.push({ type: 'gradient', gradient: convertGradient(fill.gradient) });
    }
  }
  return out;
}

/** 边框颜色变量从**节点**的 boundVariables.strokes 取，不从边框自身取 */
function convertBorder(border: SourceBorder, owner: SourceLayer | undefined): SketchBorder | null {
  if (!border.isEnabled) return null;
  const position = BORDER_POSITION[border.lineAlignment as string] as string;
  if (border.color) {
    return {
      thickness: border.width,
      type: 'color',
      position,
      color: convertColor(border.color),
      [F_VAR_COLOR]: resolveVarName(owner?.boundVariables, 'strokes'),
    };
  }
  if (border.gradient) {
    return {
      thickness: border.width,
      type: 'gradient',
      position,
      gradient: {
        type: GRADIENT_TYPE[String(border.gradient.type)] as string,
        from: border.gradient.from,
        to: border.gradient.to,
        colorStops: convertGradientStops(border.gradient),
      },
    };
  }
  return null;
}

function convertBorders(
  borders: SourceBorder[] | undefined,
  owner: SourceLayer | undefined,
): SketchBorder[] {
  const out: SketchBorder[] = [];
  for (const border of borders ?? []) {
    const converted = convertBorder(border, owner);
    if (converted) out.push(converted);
  }
  return out;
}

function convertShadows(shadows: SourceStyle['shadows']): SketchShadow[] {
  const out: SketchShadow[] = [];
  for (const shadow of shadows ?? []) {
    if (!shadow.isEnabled) continue;
    const vars = asRecord(shadow.boundVariables);
    out.push({
      type: shadow.inset ? '内阴影' : '外阴影',
      color: convertColor(shadow.color),
      blurRadius: shadow.blur,
      offsetX: shadow.x,
      offsetY: shadow.y,
      spread: shadow.spread,
      [F_VAR_COLOR]: resolveVarName(vars, 'color'),
      [F_VAR_SHADOW_X]: resolveVarName(vars, 'offsetX'),
      [F_VAR_SHADOW_Y]: resolveVarName(vars, 'offsetY'),
      [F_VAR_SHADOW_BLUR]: resolveVarName(vars, 'radius'),
      [F_VAR_SHADOW_SPREAD]: resolveVarName(vars, 'spread'),
    });
  }
  return out;
}

function convertBlurs(blurs: SourceStyle['blurs']): SketchBlur[] {
  const out: SketchBlur[] = [];
  for (const blur of blurs ?? []) {
    if (!blur?.isEnabled) continue;
    out.push({ radius: blur.radius, type: BLUR_TYPE[blur.type as string] as string });
  }
  return out;
}

/** 大小写变换：仅 upper / lower 有映射，其余归 0 */
function mapTextTransform(value: string | undefined): number {
  if (value === 'upper') return 1;
  if (value === 'lower') return 2;
  return 0;
}

/**
 * 行高/字距数值化。PERCENT 按字号折算，AUTO 记 0，其余取原始值。
 * 源字段也可能直接是数值而非 {value, unit} 对象。
 */
function resolveSpacing(spacing: unknown, fontSize: number | undefined): number | undefined {
  if (spacing === null || spacing === undefined) return undefined;
  if (!isPlainObjectValue(spacing)) return spacing as number;
  const record = spacing as { value?: number; unit?: string };
  const unit = record.unit?.toUpperCase();
  if (unit === 'PERCENT') {
    return ((record.value as number) * (fontSize as number)) / 100;
  }
  if (unit === 'AUTO') return 0;
  return record.value;
}

/** 字距百分比展示：仅 PERCENT 有值，带小数时统一两位 */
function formatSpacingPercent(spacing: unknown): string | null {
  const record = asRecord(spacing) as { value?: number; unit?: string };
  if (record.unit?.toUpperCase() !== 'PERCENT') return null;
  if (String(record.value).split('.').length === 2) {
    return `${(record.value as number).toFixed(2)}%`;
  }
  return `${record.value}%`;
}

function resolveLineHeight(font: FontLike): number | undefined {
  return resolveSpacing(font.lineHeight, font.size as number);
}

/** 富文本 run */
function convertTextRun(
  run: SourceTextRun,
  kind: DesignSourceKind,
  fallbackFont: FontLike,
): SketchTextStyle {
  const font = asRecord(run.font);
  const result: SketchTextStyle = {
    align: font.align as string,
    line: resolveLineHeight(font),
    lineUnit: asRecord(font.lineHeight).unit as string,
    font: (font.postScriptName || fallbackFont.name) as string,
    // 仅 MasterGo 链路输出字重
    d2cFontWeight: kind === 'd2c-master' ? (font.fontWeight as number) : false,
    underline: font.underline as number | boolean,
    paragraphSpacing: isXd(kind) ? resolveLineHeight(fallbackFont) : (font.lineSpacing as number),
    length: run.length,
    size: font.size as number,
    transform: mapTextTransform(font.transform as string),
    style: font.italic ? 'italic' : 'normal',
    location: run.from,
    color: run.gradient
      ? convertGradientToFills(run)
      : convertColor(run.color as SourceColor | undefined),
    spacing: resolveSpacing(font.letterSpacing, font.size as number) as number,
    spacingPercent: formatSpacingPercent(font.letterSpacing),
    spacingUnit: asRecord(font.letterSpacing).unit as string,
    strikethrough: font.linethrough ? 1 : 0,
    displayName: (font.postScriptName || fallbackFont.name) as string,
    content: run.content,
  };
  if (result.paragraphSpacing === null || result.paragraphSpacing === undefined) {
    delete result.paragraphSpacing;
  }
  result.spacing ||= 0;
  return result;
}

function convertFont(layer: SourceLayer, kind: DesignSourceKind): SketchFont {
  const text = layer.text;
  const firstRun = asRecord(text?.style);
  const runs = text?.styles ?? [];
  const runFont = asRecord(firstRun.font);
  const runColor = asRecord(firstRun.color);

  const font: SketchFont = {
    color: firstRun.gradient
      ? convertGradientToFills(firstRun as { gradient?: SourceFill['gradient'] })
      : convertColor(firstRun.color as SourceColor | undefined),
    content: text?.value,
    verticalAlignment: VERTICAL_ALIGNMENT[runFont.verticalAlignment as string],
    displayName: (runFont.postScriptName || runFont.name) as string,
    styles: [],
    size: runFont.size as number,
    spacing: resolveSpacing(runFont.letterSpacing, runFont.size as number) as number,
    spacingPercent: formatSpacingPercent(runFont.letterSpacing),
    spacingUnit: asRecord(runFont.letterSpacing).unit as string,
    align: runFont.align as string,
    // XD 链路行高取 lineSpacing 而非 lineHeight
    line: isXd(kind)
      ? runs.length > 0
        ? runs[0]?.font?.lineSpacing
        : 0
      : resolveLineHeight(runFont),
    lineUnit: asRecord(runFont.lineHeight).unit as string,
    font: (runFont.postScriptName || runFont.name) as string,
    d2cFontWeight: kind === 'd2c-master' ? (runFont.fontWeight as number) : false,
    transform: mapTextTransform(runFont.transform as string),
  };

  // 文本类变量取节点级 boundVariables；颜色变量取首个 run 的 color.boundVariables
  const vars = layer.boundVariables;
  font[F_VAR_FONT_SIZE] = resolveVarName(vars, 'fontSize');
  font[F_VAR_LINE_HEIGHT] = resolveVarName(vars, 'lineHeight');
  font[F_VAR_LETTER_SPACING] = resolveVarName(vars, 'letterSpacing');
  font[F_VAR_PARAGRAPH_SPACING] = resolveVarName(vars, 'paragraphSpacing');
  font[F_VAR_COLOR] = resolveVarName(runColor.boundVariables, 'color');
  font[F_VAR_TEXT_CONTENT] = resolveVarName(vars, 'characters');

  const paragraphSpacing = isXd(kind) ? resolveLineHeight(runFont) : runFont.lineSpacing;
  if (paragraphSpacing) {
    font.paragraphSpacing = paragraphSpacing as number;
  }
  font.spacing ||= 0;

  for (const run of runs) {
    font.styles.push(convertTextRun(run, kind, runFont));
  }
  return font;
}

/** 节点级变量：圆角（单值优先，否则四角拼串）、不透明度、宽高、左描边 */
function applyNodeVars(layer: SourceLayer, node: SketchNodeInfo): void {
  const vars = layer.boundVariables;
  if (!vars) return;

  const corner = resolveVarName(vars, 'cornerRadius');
  if (corner) node[F_VAR_CORNER] = corner;

  // 四角都未绑定时 join 出空串，这是蓝湖的既有行为，保留以维持输出一致
  const corners = CORNER_SLOTS.map((slot) => resolveVarName(vars, slot)).filter(Boolean);
  if (!corner) node[F_VAR_CORNER] = corners.join(' ');

  const opacity = resolveVarName(vars, 'opacity');
  if (opacity) node[F_VAR_OPACITY] = opacity;
  const width = resolveVarName(vars, 'width');
  if (width) node[F_VAR_WIDTH] = width;
  const height = resolveVarName(vars, 'height');
  if (height) node[F_VAR_HEIGHT] = height;
  const strokeLeft = resolveVarName(vars, 'strokeLeftWeight');
  if (strokeLeft) node[F_VAR_BORDER_LEFT] = strokeLeft;
}

/** Figma 组件节点：带 origin 标记且出现任一组件字段 */
function isFigmaComponent(layer: SourceLayer): boolean {
  if (layer.origin !== 'figma') return false;
  const record = layer as unknown as Rec;
  return (
    Object.hasOwn(record, 'componentGroup') ||
    Object.hasOwn(record, 'componentProperties') ||
    Object.hasOwn(record, 'componentName')
  );
}

/** 从 paths 首项取圆角；四角对象转数组，其余形态原样透传 */
function convertPathRadius(layer: SourceLayer): SketchNodeInfo['radius'] {
  const path = layer.paths?.[0];
  if (!path) return undefined;
  const radius = path.radius;
  if (isPlainObjectValue(radius) && (radius?.topLeft as number) >= 0) {
    return [
      radius?.topLeft as number,
      radius?.topRight as number,
      radius?.bottomRight as number,
      radius?.bottomLeft as number,
    ];
  }
  return radius as SketchNodeInfo['radius'];
}

/** 层几何与变换 */
function applyGeometry(node: SketchNodeInfo, layer: SourceLayer, kind: DesignSourceKind): void {
  if (layer.rotation && layer.rotation > 0 && layer.rotation < 360) {
    node.rotation = layer.rotation;
    if (layer.transform) {
      const row0 = layer.transform[0] ?? [];
      const row1 = layer.transform[1] ?? [];
      node.transformMatrix = [row0[0], row1[0], row0[1], row1[1]] as number[];
    }
  }
  if (layer.transform && SLICE_AWARE_KINDS.includes(kind)) {
    const row0 = layer.transform[0] ?? [];
    const row1 = layer.transform[1] ?? [];
    const matrix = [row0[0], row1[0], row0[1], row1[1]].toString();
    node.isflipVertical = matrix === [1, 0, 0, -1].toString();
  }
  const radius = convertPathRadius(layer);
  if (radius) node.radius = radius;
}

/** auto-layout 间距与内边距 */
function applyLayoutSpacing(node: SketchNodeInfo, source: SourceLayer): void {
  for (const field of LAYOUT_SPACING_FIELDS) {
    if (source[field] !== undefined) node[field] = source[field];
  }
}

/** 层上所有样式：填充、边框、阴影、模糊 */
function applyStyle(node: SketchNodeInfo, layer: SourceLayer): void {
  const style = layer.style;
  if (!style) return;

  if (style.fills) {
    const fills = convertFills(style.fills);
    if (fills.length > 0) node.fills = fills;
  }
  if (style.borders) {
    const borders = convertBorders(style.borders, layer);
    if (borders.length > 0) node.borders = borders;
  }
  if (style.shadows) {
    const shadows = convertShadows(style.shadows);
    if (shadows.length > 0) node.shadow = shadows;
  }
  if (style.blurs && style.blurs.length > 0) {
    node.blur = convertBlurs(style.blurs);
  }
}

/** 共享样式（色板）名回填到已生成的填充/文字/阴影/边框颜色上 */
function applySharedStyle(node: SketchNodeInfo, layer: SourceLayer): void {
  const shared = layer.sharedStyle;
  if (!shared) return;

  if (node.fills && shared.fill) {
    for (const fill of node.fills) {
      if (fill.type === 'color') fill.color.swatchName = shared.fill.name;
    }
  }
  if (node.font && shared.text) {
    const color = node.font.color;
    // 渐变文本的 color 是 fills 数组，数组不承载 swatchName
    if (!Array.isArray(color)) color.swatchName = shared.text.name;
  }
  if (node.shadow && shared.effects) {
    for (const shadow of node.shadow) shadow.color.swatchName = shared.effects.name;
  }
  if (node.blur && shared.effects) {
    const blurs = Array.isArray(node.blur) ? node.blur : [node.blur];
    for (const blur of blurs) blur.swatchName = shared.effects.name;
  }
  if (node.borders && shared.stroke) {
    for (const border of node.borders) {
      if (border.color) border.color.swatchName = shared.stroke.name;
    }
  }
}

/**
 * 单个层的转换。输出顺序即标注页的层序：切图节点自身排在其子层之后，
 * 纯分组节点（groupLayer 且无切图）不输出。
 */
function convertLayer(
  doc: SketchDocument,
  layer: SourceLayer,
  kind: DesignSourceKind,
  parentComponent: SketchComponentData | null,
  parent: SourceLayer | null,
  insideSlice: boolean,
  expandSliceChildren: boolean,
  /** 最近一个实际输出到 info 的祖先 id（纯分组节点被提升时跳过，保证 parentID 可挂载） */
  emitParentId: string | null,
): void {
  if (!layer.visible) return;

  const sliceAware = SLICE_AWARE_KINDS.includes(kind);
  const isSlice =
    sliceAware &&
    !!layer.hasExportImage &&
    SLICE_CAPABLE_TYPES.includes(mapLayerType(layer.type) as string);

  const opacity = layer.opacity === undefined ? undefined : (layer.opacity * 100).toFixed(2);

  const node: SketchNodeInfo = {
    left: layer.frame?.left,
    isAutolayout: false,
    width: layer.frame?.width,
    influenceLeft: layer.frame?.left,
    type: mapLayerType(layer.type),
    influenceWidth: layer.frame?.width,
    opacity,
    height: layer.frame?.height,
    influenceHeight: layer.frame?.height,
    exportable: layer.hasExportImage,
    influenceTop: layer.frame?.top,
    name: layer.name,
    top: layer.frame?.top,
    from: kind,
    realFrame: layer.realFrame,
  };

  // parentID 指向最近的存活祖先：纯分组节点提升后其原节点不在 info 中，
  // 子层若引用它会失去挂载点（该语义即 HTML 渲染所需的视觉父）
  node.parentID = emitParentId;
  // id 全量写出：parentID 的挂载索引依赖它（黑盒只在组件节点上写 id，其余为补全）；
  // MasterGo 缺失源 id 时按黑盒规则生成
  node.id = kind === 'd2c-master' ? layer.id || `mg-layer-${++masterLayerIdSeq}` : layer.id;
  applyLayoutSpacing(node, layer);
  if (insideSlice) node.insideD2cSlice = true;
  if (parent) node.ownParentID = (parent as unknown as { web_id?: number }).web_id;

  applyGeometry(node, layer, kind);

  // 矢量几何透传：蓝湖标注不消费该字段，预览需要它以 svg 形状还原
  if (layer.paths?.length) node.paths = layer.paths;

  if (layer.hasExportImage) {
    node.image = {
      isNew: true,
      imageUrl: layer.image?.imageUrl,
      svgUrl: layer.image?.svgUrl,
    };
  }

  applyStyle(node, layer);
  applyNodeVars(layer, node);

  if (layer.text) node.font = convertFont(layer, kind);

  // 纯分组节点不产生自己的条目
  const emitted = layer.type !== 'groupLayer' || !!layer.image;
  if (emitted) doc.info.push(node);

  // 切图节点让出末位，使子层排在自己之前
  const deferred = layer.hasExportImage ? (doc.info.pop() ?? null) : null;

  if (parentComponent) node.componentData = parentComponent;
  if (isFigmaComponent(layer)) {
    node.id = layer.id;
    const groupName = layer.componentGroup || layer.componentName || layer.name;
    node.componentData = {
      componentGroup: groupName || 'Component',
      componentProperties: layer.componentProperties ?? {},
      type: 'self',
      id: layer.id as string,
    };
  }

  const canDescend = !isSlice || expandSliceChildren;
  const children = layer.layers ?? [];
  if (children.length > 0 && (!layer.hasExportImage || sliceAware) && canDescend) {
    const childComponent: SketchComponentData | null = node.componentData
      ? { ...node.componentData, type: 'parent', id: layer.id as string }
      : null;
    // 本层未输出（纯分组）时，子层的存活祖先是本层的存活祖先
    const childEmitParentId = emitted && node.id ? node.id : emitParentId;
    for (const child of children) {
      convertLayer(
        doc,
        child,
        kind,
        childComponent,
        layer,
        insideSlice || isSlice,
        expandSliceChildren,
        childEmitParentId,
      );
    }
  }

  if (deferred) doc.info.push(deferred);

  applySharedStyle(node, layer);
}

/** PS-UXP 导出的层序与其余链路相反，逐层翻转 */
function reverseForPsUxp(artboard: SourceArtboard): SourceLayer[] {
  const layers = [...artboard.layers].reverse();
  if (artboard.documentMode === 'artboard') {
    const last = layers.pop();
    if (last) layers.unshift(last);
  }
  const walk = (items: SourceLayer[]): void => {
    for (const item of items) {
      if (item.layers && item.layers.length > 0) {
        item.layers = [...item.layers].reverse();
        walk(item.layers);
      }
    }
  };
  walk(layers);
  return layers;
}

/**
 * 设计源文档 → 内部模型。
 *
 * 蓝湖前端按 json_url 文件名分流到这五种 kind；
 */
export function convertDesignSource(
  input: { meta: unknown },
  kind: DesignSourceKind = 'd2c-figma',
  options: ConvertOptions = {},
): SketchDocument {
  const source = input as SourceDocument;
  const artboard = source.artboard;
  if (!artboard) throw new Error('设计源文档缺少 artboard');

  if (kind === 'd2c-ps-uxp' && artboard.layers?.length) {
    artboard.layers = reverseForPsUxp(artboard);
  }

  const expandSliceChildren = options.expandD2cSliceChildren === true;

  const doc: SketchDocument = {
    pluginVersion: '2.3.9',
    sliceScale: source.meta?.sliceScale,
    ArtboardScale: 1,
    sketchVersion: {},
    pageName: 'Figma',
    skVersion: 71,
    ArtboardID: 'C4A34111-094E-44EA-B674-DFDEC5C0229B',
    flowData: [],
    skBuild: 0,
    flow: false,
    info: [],
    plVersion: '2.3.9',
    device: source.meta?.device,
    type: 'sketchPlugin',
  };

  const artboardNode: SketchNodeInfo = {
    parentID: null,
    id: kind === 'd2c-master' ? MASTER_ROOT_ARTBOARD_ID : artboard.id,
    height: artboard.frame?.height,
    position_y: artboard.frame?.top,
    width: artboard.frame?.width,
    position_x: artboard.frame?.left,
    left: 0,
    top: 0,
    name: artboard.name,
    from: kind,
    realFrame: artboard.realFrame,
    type: mapLayerType(artboard.type),
  };
  applyLayoutSpacing(artboardNode, artboard);
  applyNodeVars(artboard, artboardNode);

  // 画板自身的样式只在 style.isEnabled 时生效（与层节点的处理不同）
  const style: SourceStyle | undefined = artboard.style;
  if (style?.isEnabled && style.fills) {
    const fills = convertFills(style.fills);
    if (fills.length > 0) artboardNode.fills = fills;
    if (style.borders && style.borders.length > 0) {
      artboardNode.borders = convertBorders(style.borders, artboard);
    }
  }
  if (artboard.radius) {
    artboardNode.radius = [
      artboard.radius.topLeft as number,
      artboard.radius.topRight as number,
      artboard.radius.bottomRight as number,
      artboard.radius.bottomLeft as number,
    ];
  }

  doc.info.push(artboardNode);

  for (const layer of artboard.layers ?? []) {
    // 画板的直接子层的存活祖先即画板
    convertLayer(
      doc,
      layer,
      kind,
      null,
      artboard,
      false,
      expandSliceChildren,
      artboardNode.id ?? null,
    );
  }
  return deepFreeze(doc);
}

/**
 * 从设计源 URL 判定源形态，与蓝湖前端的分流逻辑一致（按 json_url 文件名里的标记）。
 *
 * 返回 null 表示 Sketch 插件上传链路：该链路的文档本身就是内部模型，不需要转换。
 */
export function resolveSourceKind(jsonUrl: string): DesignSourceKind | null {
  if (jsonUrl.includes('FigmaJSON')) return 'd2c-figma';
  if (jsonUrl.includes('MasterJSON')) return 'd2c-master';
  if (jsonUrl.includes('PSUXPJSON')) return 'd2c-ps-uxp';
  if (jsonUrl.includes('PSJSON')) return 'd2c-ps';
  if (jsonUrl.includes('XDJSON')) return 'd2c-xd';
  return null;
}
