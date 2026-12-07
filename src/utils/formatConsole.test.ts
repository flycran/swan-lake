import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { formatConsole } from './formatConsole';

describe('formatConsole', () => {
  it('console.crop 输出调用参数', () => {
    expect(formatConsole([{ method: 'crop', args: [10, 20, 30, 40] }])).toContain(
      'console.crop(x=10, y=20, width=30, height=40)',
    );
  });

  it('JSON 用代码块，标量用行内代码', () => {
    const out = formatConsole([{ method: 'log', args: [{ a: 1 }, 'x', 2] }]);

    expect(out).toContain('```json');
    expect(out).toContain('`x`');
    expect(out).toContain('`2`');
  });

  it('console.table 对象数组转 Markdown 表格', () => {
    const out = formatConsole([
      {
        method: 'table',
        args: [
          [
            { id: 'a', w: 1 },
            { id: 'b', w: 2 },
          ],
        ],
      },
    ]);

    expect(out).toContain('| id | w |');
    expect(out).toContain('| a | 1 |');
  });

  it('console.table 非表格数据降级为值格式化', () => {
    expect(formatConsole([{ method: 'table', args: ['x'] }])).toBe('`x`');
  });

  it('vm 沙箱产出的对象（跨 realm）同样转表格', () => {
    const rows = vm.runInNewContext('[{ id: "a", w: 1 }]');

    expect(formatConsole([{ method: 'table', args: [rows] }])).toContain('| id | w |');
  });
});
