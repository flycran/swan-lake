import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { formatConsoleCall } from './formatConsole';

describe('formatConsoleCall', () => {
  it('console.crop 输出调用参数', () => {
    expect(formatConsoleCall({ method: 'crop', args: [10, 20, 30, 40] })).toEqual([
      { type: 'text', text: '`console.crop(x=10, y=20, width=30, height=40)`' },
    ]);
  });

  it('JSON 用代码块，标量用行内代码', () => {
    expect(formatConsoleCall({ method: 'log', args: [{ a: 1 }, 'x', 2] })).toEqual([
      { type: 'code', lang: 'json', text: '{\n  "a": 1\n}' },
      { type: 'text', text: '`x` `2`' },
    ]);
  });

  it('console.table 对象数组转 Markdown 表格', () => {
    const [block] = formatConsoleCall({
      method: 'table',
      args: [
        [
          { id: 'a', w: 1 },
          { id: 'b', w: 2 },
        ],
      ],
    });
    if (block?.type !== 'text') throw new Error('表格应输出文本块');

    expect(block.text).toContain('| id | w |');
    expect(block.text).toContain('| a | 1 |');
  });

  it('console.table 非表格数据降级为值格式化', () => {
    expect(formatConsoleCall({ method: 'table', args: ['x'] })).toEqual([
      { type: 'text', text: '`x`' },
    ]);
  });

  it('vm 沙箱产出的对象（跨 realm）同样转表格', () => {
    const rows = vm.runInNewContext('[{ id: "a", w: 1 }]');
    const [block] = formatConsoleCall({ method: 'table', args: [rows] });
    if (block?.type !== 'text') throw new Error('表格应输出文本块');

    expect(block.text).toContain('| id | w |');
  });
});
