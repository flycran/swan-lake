import type { FetchDesignJsonData, Options } from '../api';
import type { RequestResult } from '../api/client';
import { client } from '../api/client.gen';

/**
 * 设计变量绑定：样式引用的命名变量，id 形如 "VariableID:4:26"。
 * 蓝湖 Web 前端只消费 name；id 仅供追溯。
 */
export interface DesignVariableBinding {
  name: string;
  id: string;
}

/**
 * 变量绑定槽位。值形状不固定：单值槽位可为对象或数组（蓝湖前端对数组长度 1 取首元素、
 * 否则映射为 name 数组）。槽位清单来自蓝湖 Web 前端 d2c 转换器的读取点。
 */
export interface DesignBoundVariables {
  color?: DesignVariableBinding;
  fills?: DesignVariableBinding[];
  strokes?: DesignVariableBinding[];
  textRangeFills?: DesignVariableBinding[];
  /** 字体变量；layer 顶层观察为数组形态，font 内观察为对象形态 */
  fontSize?: DesignVariableBinding | DesignVariableBinding[];
  fontFamily?: DesignVariableBinding | DesignVariableBinding[];
  fontWeight?: DesignVariableBinding | DesignVariableBinding[];
  /** 四角圆角变量 */
  topLeftRadius?: DesignVariableBinding;
  topRightRadius?: DesignVariableBinding;
  bottomLeftRadius?: DesignVariableBinding;
  bottomRightRadius?: DesignVariableBinding;
  /** 单值圆角变量（四角相同时的前端读取槽位） */
  cornerRadius?: DesignVariableBinding;
  /** 整层不透明度变量 */
  opacity?: DesignVariableBinding;
  /** 尺寸变量 */
  width?: DesignVariableBinding;
  height?: DesignVariableBinding;
  /** 左侧描边粗细变量 */
  strokeLeftWeight?: DesignVariableBinding;
  lineHeight?: DesignVariableBinding;
  letterSpacing?: DesignVariableBinding;
  paragraphSpacing?: DesignVariableBinding;
  /** 文本内容变量 */
  characters?: DesignVariableBinding;
  /** 阴影位移（shadow 内 boundVariables 槽位） */
  offsetX?: DesignVariableBinding;
  offsetY?: DesignVariableBinding;
  /** 阴影模糊半径（shadow 内槽位） */
  radius?: DesignVariableBinding;
  spread?: DesignVariableBinding;
}

/**
 * 矩形区域。不同导出链路坐标键名不一致：Figma 链路为 left/top，Sketch 链路为 x/y，
 * 两组键在数据中并存，读取时应做兼容。
 */
export interface DesignFrame {
  left?: number;
  top?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

/**
 * 颜色双表示：归一化浮点通道 a/r/g/b（0..1）与字符串 value（rgba(R,G,B,A)，RGB 通道 0..255）并存。
 * type 声明浮点通道的量纲：`percentage` 为 0..1（蓝湖前端乘 255 后使用），
 * `value` 时通道已是 0..255（前端原样使用）。
 */
export interface DesignColor {
  a?: number;
  r?: number;
  g?: number;
  b?: number;
  value?: string;
  type?: string;
  boundVariables?: { color?: DesignVariableBinding };
}

export interface DesignFill {
  type?: string;
  color?: DesignColor;
  opacity?: number;
  isEnabled?: boolean;
  blendMode?: number;
  /** 与 fill.color.boundVariables 重复出现，两处可能同时存在 */
  boundVariables?: { color?: DesignVariableBinding };
  /** Sketch 风格导出链路的填充类型（0=纯色、1=线性渐变），Figma 链路下未实测 */
  fillType?: number;
  /** Figma 链路的渐变形状，蓝湖前端按 stops 读取 */
  gradient?: {
    /** 0=linear、1=radial、2=angular、3=diamond（蓝湖前端的映射表） */
    type?: number;
    from?: { x?: number; y?: number };
    to?: { x?: number; y?: number };
    /** 渐变向量的 2×3 仿射矩阵 */
    transform?: number[][];
    /** Figma 链路的渐变 stop 数组（蓝湖 Web 前端读取此键） */
    stops?: Array<{ color?: DesignColor; position?: number }>;
    /** Sketch 风格导出链路的 stop 数组（lanhu-mcp 旧代码读取此键），与 stops 的并存分布未实测 */
    colorStops?: Array<{ color?: DesignColor; position?: number }>;
  };
}

export interface DesignBorder {
  blendMode?: number;
  isEnabled?: boolean;
  opacity?: number;
  lineAlignment?: string;
  style?: string;
  /** 描边粗细；蓝湖前端作为唯一 thickness 来源读取。与 widths 并存，二者需做兼容 */
  width?: number;
  widths?: { left?: number; right?: number; top?: number; bottom?: number };
  lineCap?: string;
  lineJoin?: string;
  miterLimit?: number;
  color?: DesignColor;
  /** 渐变描边填充，与 color 互斥（蓝湖前端按 color 优先、渐变兜底处理） */
  gradient?: DesignFill['gradient'];
}

/**
 * 阴影。位移/模糊存在两组键名：蓝湖 Web 前端读 x/y/blur，lanhu-mcp 旧代码读
 * offsetX/offsetY/blurRadius；两组的分布未实测，读取时应做兼容。
 */
export interface DesignShadow {
  offsetX?: number;
  offsetY?: number;
  blurRadius?: number;
  x?: number;
  y?: number;
  blur?: number;
  spread?: number;
  /** true 为内阴影（蓝湖前端按 inset 区分内外阴影） */
  inset?: boolean;
  color?: DesignColor;
  isEnabled?: boolean;
}

/** 模糊效果。type 观察为 Figma 风格枚举名（Gaussian=高斯模糊、Background=背景模糊） */
export interface DesignBlur {
  isEnabled?: boolean;
  radius?: number;
  type?: string;
}

export interface DesignStyle {
  isEnabled?: boolean;
  opacity?: number;
  blendMode?: number;
  fills?: DesignFill[];
  borders?: DesignBorder[];
  shadows?: DesignShadow[];
  blurs?: DesignBlur[];
  boundVariables?: DesignBoundVariables;
  /** 四角圆角的变量绑定（与 radius 的数值四角形态互斥出现） */
  topLeftRadius?: DesignVariableBinding;
  topRightRadius?: DesignVariableBinding;
  bottomRightRadius?: DesignVariableBinding;
  bottomLeftRadius?: DesignVariableBinding;
}

/**
 * 圆角。两种观察形态并存：{ value } 与四角 { topLeft, topRight, bottomRight, bottomLeft }。
 */
export interface DesignRadius {
  value?: number;
  boundVariables?: DesignBoundVariables;
  topLeft?: number;
  topRight?: number;
  bottomRight?: number;
  bottomLeft?: number;
}

export interface DesignFont {
  postScriptName?: string;
  name?: string;
  size?: number;
  /** 数值字重，与字符串 type（如 "Medium"）并存 */
  fontWeight?: number;
  type?: string;
  align?: string;
  verticalAlignment?: string;
  /** 大小写变换，观察到 "upper"/"lower"，缺省为不变换 */
  transform?: string;
  lineHeight?: { value?: number; unit?: string };
  letterSpacing?: { value?: number; unit?: string };
  underline?: number | boolean;
  linethrough?: boolean;
  bold?: boolean;
  italic?: boolean;
  lineSpacing?: number;
  boundVariables?: DesignBoundVariables;
}

/**
 * 富文本 run；from/to 偏移按 UTF-16 code unit 计数。
 * 蓝湖 Web 前端只用 from + length 定位区间，不读 to；实测 text.style 顶层副本的
 * to 可与 length 矛盾（from=0, to=1, length=6），不应作为可信区间端点。
 */
export interface DesignTextRun {
  from?: number;
  to?: number;
  length?: number;
  content?: string;
  font?: DesignFont;
  color?: DesignColor;
  /** 渐变文本填充，与 color 互斥 */
  gradient?: DesignFill['gradient'];
}

/**
 * 文本容器。frame 用 left/top/width/height，与 layer.frame 的 x/y 键名不一致。
 * style 为与首 run 等价的副本，styles 才是完整 run 数组。
 */
export interface DesignText {
  style?: DesignTextRun;
  styles?: DesignTextRun[];
  value?: string;
  frame?: DesignFrame;
}

/** 节点形状描述，结构未完整记录（观察到 type/frame/radius 等键） */
export interface DesignPath {
  type?: string;
  frame?: DesignFrame;
  radius?: DesignRadius;
}

/**
 * 层节点。layers 可为扁平数组（子节点可先于父节点出现，节点 id 可重复、可缺失），
 * 也可为嵌套形态（Figma 链路实测存在）；两种形态并存，遍历需做兼容。
 */
export interface DesignLayer {
  name?: string;
  /**
   * 观察到 artboard / groupLayer / shapeLayer / textLayer / bitmapLayer /
   * symbolInstence 等；蓝湖前端映射表还覆盖 symbolMaster、symbol、artboard-group、
   * framedGroupSection。
   */
  type?: string;
  /** Figma 形如 "207:522"，存在 "I…;…" 分号复合形态；可缺失 */
  id?: string;
  /**
   * id 的别名拼写，消费代码三者同读。注意：蓝湖 Web 前端对 Figma 链路只读 id，
   * 该别名属于 Sketch 插件上传链路的文档形状，属消费侧兼容。
   */
  objectID?: string;
  do_objectID?: string;
  /**
   * 父节点 id 的三种观察拼写。同上，Figma 链路的树由嵌套 layers 重建，
   * 蓝湖 Web 前端不读取这些键，属 Sketch 链路/消费侧兼容。
   */
  parentID?: string;
  parentId?: string;
  parent_id?: string;
  frame?: DesignFrame;
  realFrame?: DesignFrame;
  combinedFrame?: DesignFrame;
  /** 2×3 仿射矩阵 [[a,c,tx],[b,d,ty]] */
  transform?: number[][];
  rotation?: number;
  radius?: DesignRadius;
  style?: DesignStyle;
  text?: DesignText;
  boundVariables?: DesignBoundVariables;
  /** false 时整棵子树被蓝湖前端丢弃 */
  visible?: boolean;
  clipped?: boolean;
  isMask?: boolean;
  opacity?: number;
  paths?: DesignPath[];
  /** 来源标识，观察到 "figma"；蓝湖前端以此判断组件节点 */
  origin?: string;
  componentName?: string;
  /** 布尔运算枚举值，观察为数字 */
  booleanOperation?: number;
  /** 组件分组名，如 "<Icon>" */
  componentGroup?: string;
  /** 实例属性覆盖表，键为属性名；值为 { type, value, preferredValues }，结构未展开记录 */
  componentProperties?: Record<string, unknown>;
  /** 填充几何（SVG path 数据）；蓝湖 Web 前端未读取 */
  fillGeometry?: Array<{ data?: string }>;
  /** 描边几何；蓝湖 Web 前端未读取 */
  strokeGeometry?: Array<{ data?: string }>;
  /** 子路径，元素结构未展开记录；蓝湖 Web 前端未读取 */
  subpaths?: unknown[];
  /** 共享样式（色板）引用：四个槽位各含展示名，蓝湖前端据此标注 swatchName */
  sharedStyle?: {
    fill?: { name?: string };
    text?: { name?: string };
    effects?: { name?: string };
    stroke?: { name?: string };
  };
  /** 切图资源；hasExportImage 为 true 时蓝湖前端读取 imageUrl / svgUrl */
  image?: { imageUrl?: string; svgUrl?: string };
  hasExportImage?: boolean;
  hasExportDDSImage?: boolean;
  layers?: DesignLayer[];
}

export interface DesignMeta {
  /** 导出设备描述，如 "Android mdpi"、"Web @1x" */
  device?: string;
  /**
   * 切图倍率；与引用光栅的实际倍率关系未定义（观察到二者不一致）。
   * 蓝湖前端缺失时的回退：按切图节点 images.base 查表（ios_1x=4、ios_2x=2、
   * ios_3x=4/3），否则默认 2。
   */
  sliceScale?: number;
  /** 不等于画板的 image_id */
  id?: string;
  host?: { name?: string; version?: string };
  plugin?: { name?: string; version?: string };
}

/**
 * 画板节点。画板本身也是 layer 形状的节点（实测携带 name/style/radius/transform
 * 等全套字段），仅 layers 表示子节点数组。
 */
export interface DesignArtboard extends DesignLayer {
  layers: DesignLayer[];
}

/**
 * 设计源数据文档（versions[].json_url 指向的 JSON）。
 * 上游为无契约的私有接口，字段可能随版本变化；数据中的未知键由结构类型的开放赋值自然忽略。
 */
export interface DesignSourceDocument {
  meta?: DesignMeta;
  /** 切图资源 URL 列表（PNG/SVG 直链）；蓝湖前端兜底取首元素作为切片预览 */
  assets?: string[];
  artboard?: DesignArtboard;
}

/**
 * 抓取 versions[].json_url 指向的设计源数据 JSON。
 * 入参为签名 URL 完整地址；经 URL 拆解后走全局 client 发送，复用其请求头、Cookie 与 GET 缓存。
 */
export const fetchDesignSource = <ThrowOnError extends boolean = false>(
  jsonUrl: string,
  options?: Options<FetchDesignJsonData, ThrowOnError>,
): RequestResult<DesignSourceDocument, unknown, ThrowOnError> => {
  const { origin, pathname, search } = new URL(jsonUrl);
  return (options?.client ?? client).get<DesignSourceDocument, unknown, ThrowOnError>({
    security: [{ name: 'Cookie', type: 'apiKey' }],
    url: `${pathname}${search}`,
    baseUrl: origin,
    ...options,
  });
};
