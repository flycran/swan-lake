import type { DesignInfo, ImageSummary } from '../../api';

/** dds_jump_status=1 是当前唯一确认的“已开启设计图转代码”状态。 */
export function supportsCodegen(target: ImageSummary | DesignInfo): boolean {
  return target.dds_jump_status === 1;
}

/** code 元数据节点在画布中的位置和尺寸 */
export interface CodeMetadataRowDims {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * code 元数据树节点；`data_resource_url` 指向的 JSON 以根节点表示整张画板。
 * 样式键来自蓝湖 codegen 输出，按 CSS 属性动态变化，这里不逐一收紧。
 */
export interface CodeMetadataNode {
  style: Record<string, unknown>;
  rowDims: CodeMetadataRowDims;
  eleName: string;
  id: string;
  layerId: string;
  type: string;
  data: { value: string };
  uiType: string;
  uiTypeProb: Record<string, unknown>;
  componentName: string;
  props: {
    className: string;
    style?: Record<string, unknown>;
    text?: string;
    lines?: number;
    /** lanhuimage 的切图地址；可能是 OSS URL，也可能是数据绑定表达式 */
    src?: string;
  };
  children: CodeMetadataNode[];
  alignJustify?: Record<string, unknown>;
  loopType?: boolean;
  designType?: string;
  isddsAdaptive?: string;
  thirdpartyComponent?: string;
}
