/**
 * 从内部模型 `SketchDocument` 重建层级树。
 *
 * 建树唯一依据是节点上的 `parentID`：d2c 各链路由转换器从源嵌套树直接补全
 * （源嵌套树即真实层级，转换器遍历时零推断写入），Sketch 上传文档原生携带。
 * 因此该函数对所有源格式行为一致。
 *
 * 语义对齐蓝湖 Icfe（parentID 挂载 + 按数组序排子层 + slice 类型沉底），并做一处
 * 适配：画板的 parentID 为 null（蓝湖 Icfe 的 root 判定是"没有 parentID 属性"，
 * 这里放宽为"缺失或 null"，因为转换器总是写出该字段）。
 *
 * 验证方式：parentID 由源嵌套树直写（结构即 ground truth）；另有对拍脚本将
 * 建树结果与源文档真实树逐父子对比较（6 画板 100% 一致）。蓝湖黑盒无树输出，
 * 不存在与蓝湖的直接对拍。
 */
import packageJson from '../../../package.json';
import type { SketchDocument, SketchNodeInfo } from './model';

/** 源数据异常统一引导到仓库 issue 反馈 */
const ISSUE_URL = `${packageJson.repository.url.replace(/\.git$/, '')}/issues/new`;

/** 层级树节点：内部模型节点 + 子树与深度，无父回指（可 JSON 序列化） */
export interface SketchLayerNode extends SketchNodeInfo {
  children: SketchLayerNode[];
  /** 相对根的深度：画板 0，逐层 +1 */
  level: number;
}

interface WorkNode {
  data: SketchNodeInfo;
  children: WorkNode[];
}

function isRootCandidate(node: SketchNodeInfo): boolean {
  // 画板（转换器输出 null）与 Sketch 文档中不带 parentID 属性的节点
  return node.parentID === null || node.parentID === undefined || !Object.hasOwn(node, 'parentID');
}

function toTree(work: WorkNode, level: number): SketchLayerNode {
  return {
    ...work.data,
    level,
    children: work.children.map((c) => toTree(c, level + 1)),
  };
}

/**
 * 按 `parentID` 重建层级树，返回以画板为根的节点。
 *
 * 与蓝湖 Icfe 的两处刻意差异：
 * - parentID 指向不存在节点时挂到画板（蓝湖丢弃该节点）；
 * - children 按数组顺序排列（Icfe 的 unshift + originIndex 排序在本数据上等价，
 *   因为本转换器输出顺序本身就是 DFS 先序）。
 */
export function buildLayerTree(doc: SketchDocument): SketchLayerNode {
  const info = doc.info;
  if (info.length === 0) throw new Error('SketchDocument.info 为空，无法建树');

  const byId = new Map<string, WorkNode>();
  let root: WorkNode | null = null;
  info.forEach((data) => {
    const work: WorkNode = { data, children: [] };
    if (isRootCandidate(data)) {
      root = root ?? work; // 画板在 info 首位，取第一个根候选
      return;
    }
    const id = data.id;
    if (id !== undefined) byId.set(id, work);
  });
  if (!root) throw new Error('info 中不存在画板节点（所有节点都带 parentID）');

  for (const work of byId.values()) {
    const parentID = work.data.parentID as string;
    const parent = byId.get(parentID) ?? root; // 父缺失时挂画板，不丢节点
    parent.children.push(work);
  }

  const sortChildren = (work: WorkNode): void => {
    // Icfe sortNode 语义：slice 类型沉底，其余保持数组序（稳定排序）
    work.children.sort((a, b) => {
      const aSlice = a.data.type === 'slice';
      const bSlice = b.data.type === 'slice';
      if (aSlice && bSlice) return 0;
      return aSlice ? 1 : bSlice ? -1 : 0;
    });
    for (const child of work.children) sortChildren(child);
  };
  sortChildren(root);

  return toTree(root, 0);
}

/** 树 → DFS 拍平（节点顺序即蓝湖图层顺序；level 标记保留在节点上） */
export function flattenLayerTree(root: SketchLayerNode): SketchLayerNode[] {
  const out: SketchLayerNode[] = [];
  const walk = (node: SketchLayerNode): void => {
    out.push(node);
    for (const child of node.children) walk(child);
  };
  walk(root);
  return out;
}

export interface LayerIndex {
  byId: Map<string, SketchLayerNode>;
  /** 树中存在重复 id 的集合；是否视为错误由调用方按本次请求判断 */
  duplicated: Set<string>;
}

/** 树 → 按 id 索引；重复 id 保留首次出现的节点，并记入 duplicated */
export function indexLayerTree(root: SketchLayerNode): LayerIndex {
  const byId = new Map<string, SketchLayerNode>();
  const duplicated = new Set<string>();
  for (const node of flattenLayerTree(root)) {
    if (node.id === undefined) continue;
    if (byId.has(node.id)) {
      duplicated.add(node.id);
      continue;
    }
    byId.set(node.id, node);
  }
  return { byId, duplicated };
}

/** 请求命中源数据中的重复 id 时无法确定目标，统一提示 */
export function duplicateLayerReason(): string {
  return `图层 id 重复，无法确定目标。请携带画板信息前往 ${ISSUE_URL} 创建 issue。`;
}
