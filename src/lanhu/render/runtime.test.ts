import { describe, expect, it, vi } from 'vitest';
import figmaJson from '../../../mocks/figma_json.json';
import { toolWrap } from '../../tool-result';
import { convertDesignSource } from '../design/convert';
import { buildLayerTree } from '../design/tree';
import { runScript } from './runtime';
import { buildVirtualDOM, type LanhuElement } from './vdom';

const build = (): LanhuElement =>
  buildVirtualDOM(buildLayerTree(convertDesignSource(figmaJson, 'd2c-figma')));

interface ToolResultLike {
  content: Array<{ type: string; text?: string }>;
}

async function runAndCollect(
  code: string,
  root: LanhuElement = build(),
): Promise<{ result: ToolResultLike; root: LanhuElement; error: boolean; text: string }> {
  const wrapped = toolWrap(async () => {
    await runScript(root, code);
  });
  const result = (await wrapped(undefined, undefined)) as ToolResultLike;
  return {
    result,
    root,
    error: result.content.some(
      (block) => block.text?.startsWith('## 提示') && block.text.includes('执行错误'),
    ),
    text: result.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('\n'),
  };
}

describe('执行层', () => {
  it('用户代码可在隔离上下文查询虚拟 DOM', async () => {
    const { text } = await runAndCollect(
      `
      console.log('views', root.querySelectorAll('view').length);
      console.log('text', root.querySelector('text')?.textContent ?? null);
    `,
    );

    expect(text).toContain('views');
    expect(text).toContain('DESIGN CAPABILITY LAB');
  });

  it('用户代码可读取构建时写入的样式', async () => {
    const { text } = await runAndCollect(
      `console.log(typeof root.style, root.style.length > 0, 'css' in root);`,
    );

    expect(text).toContain('object');
    expect(text).toContain('true');
    expect(text).toContain('false');
  });

  it('用户代码可读取设计图绝对坐标', async () => {
    const { text } = await runAndCollect(
      `
      const first = root.children[0];
      console.log(first.getBoundingClientRect().x, first.getBoundingClientRect().width);
    `,
    );

    expect(text).toContain('48');
    expect(text).toContain('279');
  });

  it('console 各级别输出实时进入 ToolResult', async () => {
    const { text } = await runAndCollect(`console.warn('w'); console.error('e');`);

    expect(text).toContain('w');
    expect(text).toContain('e');
  });

  it('console.crop 参数非法时输出提示', async () => {
    const { text } = await runAndCollect('console.crop(1, 2);');

    expect(text).toContain('view 图层缺少有效尺寸');
  });

  it('console.crop 缺少底图地址时输出提示', async () => {
    const { text } = await runAndCollect('console.crop(root);');

    expect(text).toContain('设计画板版本缺少底图 URL');
  });

  it('沙箱内无宿主能力', async () => {
    const { text } = await runAndCollect(
      `console.log(typeof process, typeof require, typeof fetch);`,
    );

    expect(text).toContain('undefined');
  });

  it('语法错误不抛出，进 ToolResult 提示', async () => {
    const { error, text } = await runAndCollect('this is not valid js ===');

    expect(error).toBe(true);
    expect(text).toContain('执行错误');
  });
});
