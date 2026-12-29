/**
 * 设计图加载：画板信息 → 最新版本 → 设计源 → 内部模型 → 层树。
 *
 * 工具层复用这里的组合，避免各工具重复拼接口调用与解析步骤。
 */
import type { DesignInfo } from '../../api';
import { getDesignImageInfo } from '../../api';

export type { DesignInfo } from '../../api';

import { isBusinessSuccess, isSuccessResult } from '../../utils/request-result-helpers';
import { fetchDesignSource } from '../api/fetch';
import { convertDesignSource, resolveSourceKind } from './convert';
import type { SketchDocument } from './model';
import { buildLayerTree, type SketchArtboardNode, type SketchLayerNode } from './tree';

export type DesignVersion = DesignInfo['versions'][number];

export interface LoadedDesign {
  info: DesignInfo;
  version: DesignVersion;
  tree: SketchArtboardNode;
}

function hasArtboardSize(tree: SketchLayerNode): tree is SketchArtboardNode {
  return (
    typeof tree.width === 'number' &&
    tree.width > 0 &&
    typeof tree.height === 'number' &&
    tree.height > 0
  );
}

export async function loadDesignTree(projectId: string, imageId: string): Promise<LoadedDesign> {
  const infoRes = await getDesignImageInfo({
    query: { project_id: projectId, image_id: imageId, dds_status: '1' },
  });
  if (!isSuccessResult(infoRes)) {
    throw new Error(`拉取设计图信息失败：${String(infoRes.error)}`);
  }

  const body = infoRes.data;
  const { code, msg } = body;
  if (!isBusinessSuccess(body)) {
    throw new Error(code === '10009' ? '画板不存在' : msg || '拉取设计图信息失败');
  }

  const info = body.result;
  const version = info.versions[0];
  if (!version) throw new Error('设计图缺少版本信息');
  if (!version.json_url) {
    throw new Error('画板缺少设计源文件（json_url 为空），该画板可能未正常上传');
  }

  const sourceRes = await fetchDesignSource(version.json_url);

  if (!isSuccessResult(sourceRes)) throw new Error(`拉取设计源失败：${String(sourceRes.error)}`);

  const raw = sourceRes.data;
  const kind = resolveSourceKind(version.json_url);
  const doc: SketchDocument = kind
    ? convertDesignSource(raw, kind)
    : (raw as unknown as SketchDocument);

  const tree = buildLayerTree(doc);
  if (!hasArtboardSize(tree)) throw new Error('设计图缺少有效尺寸');

  return { info, version, tree };
}
