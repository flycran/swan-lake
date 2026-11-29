export const FormatContent = {
  text: (text: string) => {
    return {
      content: [
        {
          type: 'text' as const,
          text,
        },
      ],
    };
  },
};

/** 源数据异常等非阻断提示：输出末尾统一区块；无警告返回空串 */
export function formatWarnings(warnings: string[]): string {
  if (warnings.length === 0) return '';
  return ['## 提示', ...warnings.map((warning) => `- ${warning}`)].join('\n');
}

/** 图层批量处理的失败汇总：每行一条，lid 在前便于定位 */
export function formatLayerFailures(failures: { lid: string; reason: string }[]): string {
  return `以下图层处理失败：\n${failures.map(({ lid, reason }) => `- ${lid}：${reason}`).join('\n')}`;
}

export const textOffsetSlice = (input: any, offset: number) => {
  let text: string = input;
  if (typeof input === 'object') {
    try {
      text = JSON.stringify(input);
    } catch {
      text = String(input);
    }
  } else if (typeof input !== 'string') {
    text = String(input);
  }
  return text.slice(offset);
};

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
