import { getDesignImageInfoOptions } from '../../api/@tanstack/react-query.gen';
import { read } from '../api/query-client';

/** 产品文档的元信息，字段按最新版本取值 */
export interface ProductDocumentMeta {
  name?: string;
  type: string;
  version: string;
  /** 非 Axure 文档的源文件地址 */
  sourceUrl?: string;
  /** Axure 文档的工程 mapping 地址 */
  mappingUrl?: string;
}

/** 读取文档元信息；接口失败时透传服务端 msg */
export async function loadProductDocument(
  projectId: string,
  docId: string,
): Promise<ProductDocumentMeta> {
  const body = await read(
    getDesignImageInfoOptions({ query: { project_id: projectId, image_id: docId } }),
  );
  const info = body.result;
  const version = info.versions[0];
  if (!version) throw new Error('文档缺少版本信息');
  if (!info.type) throw new Error('文档缺少类型');

  return {
    type: info.type,
    version: version.id,
    sourceUrl: version.url,
    mappingUrl: version.json_url,
  };
}
