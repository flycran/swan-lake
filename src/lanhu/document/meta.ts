import { getDesignImageInfo } from '../../api';
import { unwrap } from '../../utils/request-result-helpers';

/** 产品文档的元信息，字段按最新版本取值 */
export interface ProductDocumentMeta {
  id: string;
  name: string;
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
  const body = unwrap(
    await getDesignImageInfo({ query: { project_id: projectId, image_id: docId } }),
  );
  const info = body.result;
  const version = info?.versions?.[0];
  if (!info || !version) throw new Error('文档缺少版本信息');

  return {
    id: info.id ?? docId,
    name: info.name ?? '',
    type: info.type ?? '',
    version: version.id,
    sourceUrl: version.url,
    mappingUrl: version.json_url,
  };
}
