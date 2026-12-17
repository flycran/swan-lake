/** 浏览器挂载预览和交互所需的节点数据，样式已由服务端计算。 */
export interface PreviewNode {
  id: string;
  name?: string;
  type?: string;
  left?: number;
  top?: number;
  width?: number;
  height?: number;
  style: Record<string, string | number>;
  unrepresented: string[];
  textRuns: Record<string, string | number>[];
}

/** 后端计算、预览客户端消费的完整预览数据。 */
export interface PreviewPayload {
  html: string;
  width: number;
  height: number;
  nodes: PreviewNode[];
}
