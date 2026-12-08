/**
 * 蓝湖前端内部设计模型（`type: "sketchPlugin"` 文档形状）。
 *
 * 这是蓝湖标注页真正消费的格式：Figma / MasterGo / PS / XD 的源 JSON 都先被转换成它，
 * Sketch 插件上传的文档本身就是这个形状。字段名（含 `_varXxxName` 这类下划线前缀）
 * 属于蓝湖私有约定，不要改名。
 */

/** realFrame 是源数据原样透传，故形状与源侧坐标一致 */
export interface SketchFrame {
  left?: number;
  top?: number;
  width?: number;
  height?: number;
}

/** 样式变量的名字：单槽位可能是单值，也可能是多值 */
export type SketchVarName = string | string[] | null | undefined;

export interface SketchColor {
  r: number;
  g: number;
  b: number;
  a: number;
  value: string;
  /** 共享样式（色板）名，仅当节点带 sharedStyle 时出现 */
  swatchName?: string;
}

export interface SketchGradientStop {
  position: number;
  color: SketchColor;
  _varColorName: SketchVarName;
}

export interface SketchGradient {
  /** 由源数据数字枚举映射：0=linear、1=radial、2=angular、3=diamond */
  type: string;
  from?: { x?: number; y?: number };
  to?: { x?: number; y?: number };
  colorStops: SketchGradientStop[];
  transform?: number[][];
}

export interface SketchColorFill {
  type: 'color';
  color: SketchColor;
  _varColorName: SketchVarName;
}

export interface SketchGradientFill {
  type: 'gradient';
  gradient: SketchGradient;
}

export type SketchFill = SketchColorFill | SketchGradientFill;

export interface SketchBorder {
  thickness?: number;
  type: 'color' | 'gradient';
  /** 内边框 / 中心边框 / 外边框 */
  position?: string;
  color?: SketchColor;
  _varColorName?: SketchVarName;
  gradient?: Omit<SketchGradient, 'transform'>;
}

export interface SketchShadow {
  /** 内阴影 / 外阴影 */
  type: string;
  color: SketchColor;
  blurRadius?: number;
  offsetX?: number;
  offsetY?: number;
  spread?: number;
  _varColorName?: SketchVarName;
  _varShadowXName?: SketchVarName;
  _varShadowYName?: SketchVarName;
  _varShadowBlurName?: SketchVarName;
  _varShadowSpreadName?: SketchVarName;
}

export interface SketchBlur {
  radius?: number;
  /** d2c 数组形态：高斯模糊 / 背景模糊 */
  type?: string;
  /** Sketch 直通对象形态的模糊类型：3 表示背景模糊，走 backdrop-filter */
  blurType?: number;
  swatchName?: string;
}

/**
 * 内部模型的 blur 有两种合法形态：d2c 转换器输出数组，Sketch 插件直通的文档为单对象。
 * 与官方 getBlurInfo 的 `e instanceof Array` 分流一致。
 */
export type SketchBlurValue = SketchBlur | SketchBlur[];

/** 富文本 run */
export interface SketchTextStyle {
  align?: string;
  line?: number;
  lineUnit?: string;
  font?: string;
  /** 仅 MasterGo 链路输出字重，其余链路为 false */
  d2cFontWeight?: number | false;
  underline?: number | boolean;
  paragraphSpacing?: number;
  length?: number;
  size?: number;
  /** 大小写变换：0 不变、1 大写、2 小写 */
  transform: number;
  /** italic / normal */
  style: string;
  /** run 起点（UTF-16 code unit） */
  location?: number;
  color: SketchFill[] | SketchColor;
  spacing: number;
  spacingPercent: string | null;
  spacingUnit?: string;
  strikethrough: number;
  displayName?: string;
  content?: string;
}

export interface SketchFont {
  color: SketchFill[] | SketchColor;
  content?: string;
  /** 0 上、1 中、2 下 */
  verticalAlignment?: number;
  displayName?: string;
  styles: SketchTextStyle[];
  size?: number;
  spacing: number;
  spacingPercent: string | null;
  spacingUnit?: string;
  align?: string;
  line?: number;
  lineUnit?: string;
  font?: string;
  d2cFontWeight?: number | false;
  transform: number;
  paragraphSpacing?: number;
  _varFontSizeName?: SketchVarName;
  _varLineHeightName?: SketchVarName;
  _varLetterSpacingName?: SketchVarName;
  _varParagraphSpacingName?: SketchVarName;
  _varColorName?: SketchVarName;
  _varTextContentName?: SketchVarName;
}

/** 组件信息；子节点继承时 type 变为 parent */
export interface SketchComponentData {
  componentGroup: string;
  componentProperties: Record<string, unknown>;
  type: 'self' | 'parent' | string;
  id: string;
}

export interface SketchImage {
  isNew: true;
  imageUrl?: string;
  svgUrl?: string;
}

/**
 * 单个节点。画板与其后代共用该形状，但画板只填 position_x/position_y 等少数字段，
 * 不填 isAutolayout、influence 系列、opacity、exportable 这一组。
 */
export interface SketchNodeInfo {
  left?: number;
  top?: number;
  width?: number;
  height?: number;
  influenceLeft?: number;
  influenceTop?: number;
  influenceWidth?: number;
  influenceHeight?: number;
  position_x?: number;
  position_y?: number;
  isAutolayout?: boolean;
  /** 源类型映射后的值：frame / shape / text / bitmap / layer-group / symbol */
  type?: string;
  /** 百分比字符串，如 "100.00" */
  opacity?: string;
  exportable?: boolean;
  name?: string;
  /** 转换来源，如 "d2c-figma" */
  from?: string;
  realFrame?: SketchFrame;
  insideD2cSlice?: boolean;
  ownParentID?: number;
  rotation?: number;
  /** [a, b, c, d]：源 transform 的 [[a,c,tx],[b,d,ty]] 取 [0][0],[1][0],[0][1],[1][1] */
  transformMatrix?: number[];
  isflipVertical?: boolean;
  /** 四角圆角数组；源数据未给出四角时为原始值透传 */
  radius?: number[] | number | Record<string, unknown>;
  image?: SketchImage;
  fills?: SketchFill[];
  borders?: SketchBorder[];
  shadow?: SketchShadow[];
  blur?: SketchBlurValue;
  font?: SketchFont;
  /** 矢量几何（蓝湖标注不消费该字段，预览需要它以 svg 形状还原） */
  paths?: SketchPath[];
  /** auto-layout 子项间距与内边距，源侧存在即透传 */
  itemSpacing?: number;
  paddingLeft?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  id?: string;
  componentData?: SketchComponentData;
  /**
   * 父节点 id；画板为 null。蓝湖的 Sketch 上传文档原生携带此字段，其 d2c 转换器
   * 因 web_id 时机问题未写出（留有 never 生效的 ownParentID 半成品字段）——本转换器
   * 从源嵌套树直接补全，供层级重建（tree.ts）使用。
   */
  parentID?: string | null;
  _varCornerName?: SketchVarName;
  _varOpacityName?: SketchVarName;
  _varWidthName?: SketchVarName;
  _varHeightName?: SketchVarName;
  _varBorderLeftName?: SketchVarName;
}

/** 层矢量几何；源数据当前仅 rect / ellipse 两种基本形，frame 为相对层的坐标框 */
export interface SketchPath {
  /** rect / ellipse（源枚举；带贝塞尔 d 的矢量路径尚未出现） */
  type?: string;
  frame?: {
    left?: number;
    top?: number;
    width?: number;
    height?: number;
  };
  /** 源圆角形态透传（统一值或四角） */
  radius?: {
    value?: number;
    topLeft?: number;
    topRight?: number;
    bottomRight?: number;
    bottomLeft?: number;
  };
}

export interface SketchDocument {
  pluginVersion: string;
  sliceScale?: number;
  ArtboardScale: number;
  sketchVersion: Record<string, never>;
  pageName: string;
  skVersion: number;
  ArtboardID: string;
  flowData: unknown[];
  skBuild: number;
  flow: boolean;
  info: SketchNodeInfo[];
  plVersion: string;
  device?: string;
  type: 'sketchPlugin';
}
