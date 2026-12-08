/**
 * 设计图加载：画板信息 → 最新版本 → 设计源 → 内部模型 → 层树。
 *
 * 工具层复用这里的组合，避免各工具重复拼接口调用与解析步骤。
 */
import type { EnvelopeOfDesignInfo } from '../../api';
import { getDesignImageInfo } from '../../api';
import { fetchDesignSource } from '../api/fetch';
import { convertDesignSource, resolveSourceKind } from './convert';
import type { SketchDocument } from './model';
import { buildLayerTree, type SketchLayerNode } from './tree';

export type DesignInfo = NonNullable<EnvelopeOfDesignInfo['result']>;
export type DesignVersion = DesignInfo['versions'][number];

export interface LoadedDesign {
  info: DesignInfo;
  version: DesignVersion;
  tree: SketchLayerNode;
}

export async function loadDesignTree(projectId: string, imageId: string): Promise<LoadedDesign> {
  const infoRes = await getDesignImageInfo({
    query: { project_id: projectId, image_id: imageId },
  });
  if (infoRes.error) throw new Error(`拉取设计图信息失败：${String(infoRes.error)}`);

  const body = infoRes.data;
  if (!body) throw new Error('设计图接口未返回内容');
  if (body.code !== '00000') {
    throw new Error(body.code === '10009' ? '画板不存在' : body.msg || '拉取设计图信息失败');
  }

  const info = body.result;
  const version = info?.versions?.[0];
  if (!info || !version) throw new Error('设计图缺少版本信息');
  if (!version.json_url) {
    throw new Error('画板缺少设计源文件（json_url 为空），该画板可能未正常上传');
  }

  const sourceRes = await fetchDesignSource(version.json_url);
  if (sourceRes.error) throw new Error(`拉取设计源失败：${String(sourceRes.error)}`);

  // 设计源直链可能以 text/plain 返回，SDK 不会自动解析
  const raw = typeof sourceRes.data === 'string' ? JSON.parse(sourceRes.data) : sourceRes.data;
  const kind = resolveSourceKind(version.json_url);
  const doc: SketchDocument = kind
    ? convertDesignSource(raw as { meta: unknown }, kind)
    : (raw as SketchDocument);

  return { info, version, tree: buildLayerTree(doc) };
}
