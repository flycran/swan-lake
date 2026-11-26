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
