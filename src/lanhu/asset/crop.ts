import sharp from 'sharp';
import packageJson from '../../../package.json';
import { flattenLayerTree, type SketchLayerNode } from '../design/tree';

/** 源数据异常统一引导到仓库 issue 反馈 */
const ISSUE_URL = `${packageJson.repository.url.replace(/\.git$/, '')}/issues/new`;

export type CropSource = string | Buffer | Uint8Array;

export interface CroppedImage {
  lid: string;
  data: Buffer;
  mimeType: 'image/png';
  width: number;
  height: number;
}

/**
 * 按图层 id 从底图并行截取。
 *
 * 越界部分按底图边界裁剪。
 */
export async function cropLayers(
  background: CropSource,
  root: SketchLayerNode,
  lids: string[],
): Promise<CroppedImage[]> {
  const rootWidth = root.width ?? 0;
  const rootHeight = root.height ?? 0;
  if (rootWidth <= 0 || rootHeight <= 0) throw new Error('设计图缺少有效尺寸');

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

  // 只有被请求的重复 id 才有歧义；画板里存在重复但不涉及本次请求时不影响调用
  const ambiguous = lids.filter((lid) => duplicated.has(lid));
  if (ambiguous.length > 0) {
    throw new Error(
      `图层 id 重复，无法确定目标：${ambiguous.join(', ')}。请携带画板信息前往 ${ISSUE_URL} 创建 issue。`,
    );
  }

  const missing = lids.filter((lid) => !byId.has(lid));
  if (missing.length > 0) throw new Error(`未找到图层：${missing.join(', ')}`);

  const base = sharp(background);
  const meta = await base.metadata();
  if (!meta.width || !meta.height) throw new Error('底图尺寸未知');

  const rootLeft = root.left ?? 0;
  const rootTop = root.top ?? 0;
  // 设计坐标 → 底图像素：元素相对设计图的百分比 × 底图尺寸
  const scaleX = meta.width / rootWidth;
  const scaleY = meta.height / rootHeight;

  return Promise.all(
    lids.map(async (lid) => {
      const node = byId.get(lid) as SketchLayerNode;
      const width = node.width ?? 0;
      const height = node.height ?? 0;
      if (width <= 0 || height <= 0) throw new Error(`图层缺少有效尺寸：${lid}`);

      const nodeLeft = node.left ?? 0;
      const nodeTop = node.top ?? 0;
      const left = Math.max(0, Math.round((nodeLeft - rootLeft) * scaleX));
      const top = Math.max(0, Math.round((nodeTop - rootTop) * scaleY));
      const right = Math.min(
        meta.width as number,
        Math.round((nodeLeft - rootLeft + width) * scaleX),
      );
      const bottom = Math.min(
        meta.height as number,
        Math.round((nodeTop - rootTop + height) * scaleY),
      );
      if (right <= left || bottom <= top) throw new Error(`截取区域超出底图范围：${lid}`);

      const data = await base
        .clone()
        .extract({ left, top, width: right - left, height: bottom - top })
        .png()
        .toBuffer();

      return {
        lid,
        data,
        mimeType: 'image/png' as const,
        width: right - left,
        height: bottom - top,
      };
    }),
  );
}
