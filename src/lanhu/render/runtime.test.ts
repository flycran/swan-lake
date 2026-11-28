import { describe, expect, it } from 'vitest';
import figmaJson from '../../../mocks/figma_json.json';
import { convertDesignSource } from '../design/convert';
import { buildLayerTree } from '../design/tree';
import { runScript } from './runtime';
import { buildVirtualDOM, type LanhuElement } from './vdom';

const build = (): LanhuElement =>
  buildVirtualDOM(buildLayerTree(convertDesignSource(figmaJson, 'd2c-figma')));

describe('执行层', () => {
  it('用户代码可在隔离上下文查询并修改虚拟 DOM', () => {
    const root = build();
    const { logs, error } = runScript(
      root,
      `
      console.log('views', root.querySelectorAll('view').length);
      const text = root.querySelector('text');
      if (text) text.textContent = 'HELLO';
    `,
    );
    expect(error).toBeUndefined();
    expect(logs[0]?.[0]).toBe('views');
    expect(typeof logs[0]?.[1]).toBe('number');
    expect(root.querySelector('text')?.textContent).toBe('HELLO');
  });

  it('用户代码可读取懒样式', () => {
    const { logs, error } = runScript(
      build(),
      `
      console.log(typeof root.style, root.style.length > 0, 'css' in root);
    `,
    );
    expect(error).toBeUndefined();
    expect(logs[0]).toEqual(['object', true, false]);
  });

  it('用户代码可读取解算后的坐标', () => {
    const { logs, error } = runScript(
      build(),
      `
      const first = root.children[0];
      console.log(first.layout.position, typeof first.layout.left, first.style.transform);
    `,
    );
    expect(error).toBeUndefined();
    expect(logs[0]?.[0]).toBe('absolute');
    expect(logs[0]?.[1]).toBe('number');
    expect(String(logs[0]?.[2])).toMatch(/^translate\(/);
  });

  it('console 各级别输出统一收集', () => {
    const { logs } = runScript(build(), `console.warn('w'); console.error('e');`);
    expect(logs).toEqual([['w'], ['e']]);
  });

  it('沙箱内无宿主能力', () => {
    const { logs, error } = runScript(
      build(),
      `
      console.log(typeof process, typeof require, typeof fetch);
    `,
    );
    expect(error).toBeUndefined();
    expect(logs[0]).toEqual(['undefined', 'undefined', 'undefined']);
  });

  it('语法错误不抛出，进 error', () => {
    const { error } = runScript(build(), 'this is not valid js ===');
    expect(error).toBeDefined();
  });

  it('同步死循环触发超时，进 error', () => {
    const { error } = runScript(build(), 'while (true) {}', { timeout: 50 });
    expect(error).toBeDefined();
    expect(error).toMatch(/timed out|interrupted/i);
  });
});
