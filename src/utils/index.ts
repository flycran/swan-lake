/** 图层批量处理的失败汇总：每行一条，lid 在前便于定位 */
export function formatLayerFailures(failures: { lid: string; reason: string }[]): string {
  return `以下图层处理失败：\n${failures.map(({ lid, reason }) => `- ${lid}：${reason}`).join('\n')}`;
}

export const paginateSlice = <T extends unknown[] | undefined>(
  list: T,
  limit: number | undefined,
  offset: number | undefined = 0,
): T => {
  if (!list) return list;
  if (limit === undefined) {
    return list.slice(offset) as T;
  }
  return list.slice(offset, offset + limit) as T;
};
