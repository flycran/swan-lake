/**
 * console 输出 → 结果块：JSON 用代码块，标量用行内代码，console.table 转表格。
 */
export type ConsoleMethod = 'log' | 'info' | 'warn' | 'error' | 'debug' | 'table' | 'crop';

export interface ConsoleCall {
  method: ConsoleMethod;
  args: unknown[];
}

export type ConsoleBlock =
  | { type: 'text'; text: string }
  | { type: 'code'; lang: string; text: string };

export function formatConsoleCall(call: ConsoleCall): ConsoleBlock[] {
  if (call.method === 'table') return formatTable(call.args[0]);
  if (call.method === 'crop') return [{ type: 'text', text: formatCrop(call.args) }];
  return mergeText(call.args.map(formatValue).flat());
}

/** 合并相邻文本块，保留代码块作为独立单元 */
function mergeText(blocks: ConsoleBlock[]): ConsoleBlock[] {
  const merged: ConsoleBlock[] = [];
  for (const block of blocks) {
    const last = merged.at(-1);
    if (block.type === 'text' && last?.type === 'text') last.text += ` ${block.text}`;
    else merged.push({ ...block });
  }
  return merged;
}

function formatCrop(args: unknown[]): string {
  const [x, y, width, height] = args;
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof width !== 'number' ||
    typeof height !== 'number'
  ) {
    return `\`console.crop(${args.map(toText).join(', ')})\``;
  }
  return `\`console.crop(x=${x}, y=${y}, width=${width}, height=${height})\``;
}

function formatValue(value: unknown): ConsoleBlock[] {
  if (isJsonValue(value)) {
    return [{ type: 'code', lang: 'json', text: JSON.stringify(value, null, 2) }];
  }
  return [{ type: 'text', text: `\`${toText(value)}\`` }];
}

function formatTable(value: unknown): ConsoleBlock[] {
  const rows = toRows(value);
  if (!rows) return formatValue(value);
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  if (headers.length === 0) return [{ type: 'text', text: '`(empty)`' }];
  return [
    {
      type: 'text',
      text: [
        `| ${headers.join(' | ')} |`,
        `| ${headers.map(() => '---').join(' | ')} |`,
        ...rows.map((row) => `| ${headers.map((header) => toCell(row[header])).join(' | ')} |`),
      ].join('\n'),
    },
  ];
}

function toRows(value: unknown): Record<string, unknown>[] | null {
  if (Array.isArray(value)) {
    return value.every((item) => isPlainObject(item)) ? (value as Record<string, unknown>[]) : null;
  }
  if (isPlainObject(value)) {
    return Object.entries(value).map(([key, item]) =>
      isPlainObject(item) ? { index: key, ...item } : { index: key, value: item },
    );
  }
  return null;
}

function isJsonValue(value: unknown): boolean {
  return Array.isArray(value) || isPlainObject(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  // vm 沙箱产出的对象来自另一个 realm，不能按原型恒等判断
  return Object.prototype.toString.call(value) === '[object Object]';
}

function toText(value: unknown): string {
  return typeof value === 'string' ? value : String(value);
}

function toCell(value: unknown): string {
  if (value === undefined) return '';
  return toText(value).replaceAll('|', '\\|').replaceAll('\n', '<br>');
}
