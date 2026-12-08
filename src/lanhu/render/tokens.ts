/**
 * 样式 token → CSS 自定义属性声明。
 *
 * 设计师在源设计稿里给颜色、圆角、文本等绑定的变量名（含 Sketch 共享样式名）由转换器
 * 落到 `_varXxxName` / `swatchName`；这里把 token 名转成 `--name` 并写入该 token 对应的
 * 原始值。已有的样式声明保持不变，变量只作为 token 信息的旁支输出。
 */
import type { SketchColor, SketchNodeInfo, SketchVarName } from '../design/model';
import type { SketchLayerNode } from '../design/tree';

export interface TokenValueFormatters {
  /** 数值 → CSS 长度值（与样式声明共用缩放规则） */
  length: (value: number | undefined) => string;
  /** 颜色 → CSS 颜色值 */
  color: (color: SketchColor) => string;
}

/**
 * token 名 → CSS 自定义属性名。`/`、空格等非法字符归一为连字符，
 * 保证 `border/border-color-light` 这类分组名可直接用作变量名。
 */
function varName(token: string): string | undefined {
  const name = token
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return name ? `--${name}` : undefined;
}

function assign(out: Record<string, string>, token: string | undefined, value: string): void {
  if (!token) return;
  const name = varName(token);
  if (name) out[name] = value;
}

/** 圆角的四角变量以空格拼接成一个名字串，其余槽位保持单名 */
function tokenNames(value: SketchVarName, splitSpaces = false): string[] {
  if (typeof value === 'string') {
    return splitSpaces ? value.split(/\s+/).filter(Boolean) : value ? [value] : [];
  }
  if (Array.isArray(value)) return value.filter((name): name is string => Boolean(name));
  return [];
}

/**
 * 绑定名（按优先级）→ `var(--name)` 引用；无有效绑定时返回 undefined。
 * 同一槽位可能同时有变量绑定与共享样式名，样式取值时优先用前者。
 */
export function tokenReference(...bindings: SketchVarName[]): string | undefined {
  for (const binding of bindings) {
    for (const token of tokenNames(binding)) {
      const name = varName(token);
      if (name) return `var(${name})`;
    }
  }
  return undefined;
}

function radiusValues(radius: SketchNodeInfo['radius']): number[] {
  if (typeof radius === 'number') return [radius];
  return Array.isArray(radius) ? radius : [];
}

/**
 * 圆角绑定与圆角值按位对齐：四角变量数量一致时逐角返回；
 * 仅一个变量时只作用于首个圆角值（与声明的变量值保持一致）。
 */
export function radiusTokenBindings(node: SketchNodeInfo): Array<string | undefined> {
  const tokens = tokenNames(node._varCornerName, true);
  if (tokens.length === 0) return [];
  const values = radiusValues(node.radius);
  if (tokens.length === values.length) return tokens;
  if (tokens.length === 1 && values.length > 0) {
    return [tokens[0], ...Array<string | undefined>(values.length - 1).fill(undefined)];
  }
  return [];
}

function assignColor(
  out: Record<string, string>,
  color: SketchColor | undefined,
  bound: SketchVarName,
  fmt: TokenValueFormatters,
): void {
  if (!color) return;
  const value = fmt.color(color);
  for (const token of tokenNames(bound)) assign(out, token, value);
  assign(out, color.swatchName, value);
}

/** 圆角变量与圆角值按位对应；数量不一致时仅接受单 token 的常见形态 */
function assignRadius(
  out: Record<string, string>,
  node: SketchNodeInfo,
  fmt: TokenValueFormatters,
): void {
  const bindings = radiusTokenBindings(node);
  const values = radiusValues(node.radius);
  bindings.forEach((token, index) => {
    if (token) assign(out, token, fmt.length(values[index]));
  });
}

/** 节点 → CSS 自定义属性表；token 名冲突时后写覆盖（同一 token 应只有一种值） */
export function tokenDeclarations(
  node: SketchNodeInfo,
  fmt: TokenValueFormatters,
): Record<string, string> {
  const out: Record<string, string> = {};

  for (const fill of node.fills ?? []) {
    if (fill.type === 'color') {
      assignColor(out, fill.color, fill._varColorName, fmt);
      continue;
    }
    for (const stop of fill.gradient.colorStops) {
      assignColor(out, stop.color, stop._varColorName, fmt);
    }
  }

  for (const border of node.borders ?? []) {
    if (border.type === 'gradient' && border.gradient) {
      for (const stop of border.gradient.colorStops) {
        assignColor(out, stop.color, stop._varColorName, fmt);
      }
    } else {
      assignColor(out, border.color, border._varColorName, fmt);
    }
  }

  for (const shadow of node.shadow ?? []) {
    assignColor(out, shadow.color, shadow._varColorName, fmt);
    for (const token of tokenNames(shadow._varShadowXName)) {
      assign(out, token, fmt.length(shadow.offsetX));
    }
    for (const token of tokenNames(shadow._varShadowYName)) {
      assign(out, token, fmt.length(shadow.offsetY));
    }
    for (const token of tokenNames(shadow._varShadowBlurName)) {
      assign(out, token, fmt.length(shadow.blurRadius));
    }
    for (const token of tokenNames(shadow._varShadowSpreadName)) {
      assign(out, token, fmt.length(shadow.spread));
    }
  }

  const blurs = Array.isArray(node.blur) ? node.blur : node.blur ? [node.blur] : [];
  for (const blur of blurs) {
    if (blur.swatchName) assign(out, blur.swatchName, `blur(${fmt.length(blur.radius)})`);
  }

  assignRadius(out, node, fmt);
  if (node.opacity !== undefined) {
    for (const token of tokenNames(node._varOpacityName)) {
      assign(out, token, String(Number(node.opacity) / 100));
    }
  }
  for (const token of tokenNames(node._varWidthName)) {
    assign(out, token, fmt.length(node.width));
  }
  for (const token of tokenNames(node._varHeightName)) {
    assign(out, token, fmt.length(node.height));
  }
  const lastBorder = node.borders?.[node.borders.length - 1];
  if (lastBorder) {
    for (const token of tokenNames(node._varBorderLeftName)) {
      assign(out, token, fmt.length(lastBorder.thickness));
    }
  }

  const font = node.font;
  if (font) {
    if (!Array.isArray(font.color)) assignColor(out, font.color, font._varColorName, fmt);
    for (const token of tokenNames(font._varFontSizeName)) {
      assign(out, token, fmt.length(font.size));
    }
    for (const token of tokenNames(font._varLineHeightName)) {
      assign(out, token, fmt.length(font.line));
    }
    const letterSpacing = Number.parseInt(String(font.spacing ?? ''), 10);
    if (Number.isFinite(letterSpacing)) {
      for (const token of tokenNames(font._varLetterSpacingName)) {
        assign(out, token, `${letterSpacing}px`);
      }
    }
    for (const token of tokenNames(font._varParagraphSpacingName)) {
      assign(out, token, fmt.length(font.paragraphSpacing));
    }
  }

  return out;
}

/**
 * 递归收集整棵层树的 token 声明，供 `:root { --token: 值 }` 样式表注入。
 * 同名 token 后写覆盖，与单节点内的合并规则一致（同一 token 应只有一个值）。
 */
export function collectTokenVariables(
  root: SketchLayerNode,
  fmt: TokenValueFormatters,
): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (node: SketchLayerNode): void => {
    Object.assign(out, tokenDeclarations(node, fmt));
    for (const child of node.children) walk(child);
  };
  walk(root);
  return out;
}
