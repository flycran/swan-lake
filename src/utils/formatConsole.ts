/**
 * console 输出 → Markdown：JSON 用代码块，标量用行内代码，console.table 转表格。
 */
export type ConsoleMethod = 'log' | 'info' | 'warn' | 'error' | 'debug' | 'table' | 'crop';

export interface ConsoleCall {
  method: ConsoleMethod;
  args: unknown[];
}

export function formatConsole(calls: ConsoleCall[]): string {
  return calls.map(formatConsoleCall).join('\n');
}

export function formatConsoleCall(call: ConsoleCall): string {
  if (call.method === 'table') return formatTable(call.args[0]);
  if (call.method === 'crop') return formatCrop(call.args);
  return call.args.map(formatValue).join(' ');
}

function formatCrop(args: unknown[]): string {
  const [x, y, width, height] = args;
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof width !== 'number' ||
    typeof height !== 'number'
  ) {
    return `\`console.crop(${args.map(formatValue).join(', ')})\``;
  }
  return `\`console.crop(x=${x}, y=${y}, width=${width}, height=${height})\``;
}

function formatValue(value: unknown): string {
  if (isJsonValue(value)) {
    return `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``;
  }
  return `\`${toText(value)}\``;
}

function formatTable(value: unknown): string {
  const rows = toRows(value);
  if (!rows) return formatValue(value);
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  if (headers.length === 0) return '`(empty)`';
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${headers.map((header) => toCell(row[header])).join(' | ')} |`),
  ].join('\n');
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
