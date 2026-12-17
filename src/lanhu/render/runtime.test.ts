import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import figmaJson from '../../../mocks/figma_json.json';
import { toolWrap } from '../../tool-result';
import { downloadDesignImage } from '../asset/download';
import { convertDesignSource } from '../design/convert';
import { buildLayerTree, type SketchLayerNode } from '../design/tree';
import { runScript } from './runtime';
import { buildVirtualDOM, type LanhuDocument, type LanhuElement } from './vdom';

vi.mock('../asset/download', () => ({ downloadDesignImage: vi.fn() }));

const mockedDownload = vi.mocked(downloadDesignImage);
const boardUrl = 'https://example.test/board.png';

const build = (): LanhuDocument =>
  buildVirtualDOM(buildLayerTree(convertDesignSource(figmaJson, 'd2c-figma')));

interface ToolResultLike {
  content: Array<{ type: string; text?: string; data?: string }>;
}

async function runAndCollect(
  code: string,
  document: LanhuDocument = build(),
  imageUrl?: string,
  sourceScaleHint: { designWidth?: number } = {},
): Promise<{ result: ToolResultLike; root: LanhuElement; error: boolean; text: string }> {
  const wrapped = toolWrap(async () => {
    await runScript(document, code, imageUrl, sourceScaleHint);
  });
  const result = (await wrapped(undefined, undefined)) as ToolResultLike;
  return {
    result,
    root: document.artboardElement,
    error: result.content.some(
      (block) => block.text?.startsWith('## 提示') && block.text.includes('执行错误'),
    ),
    text: result.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('\n'),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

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
    const { text } = await runAndCollect('await console.crop(1, 2);');

    expect(text).toContain('view 图层缺少有效尺寸');
  });

  it('console.crop 缺少底图地址时输出提示', async () => {
    const { text } = await runAndCollect('await console.crop(root);');

    expect(text).toContain('设计画板版本缺少底图 URL');
  });

  it('沙箱内无宿主能力', async () => {
    const { text } = await runAndCollect(
      `console.log(typeof process, typeof require, typeof fetch);`,
    );

    expect(text).toContain('undefined');
  });

  it('沙箱内可用 elementsFromPoint / findByText 和 name 属性定位图层', async () => {
    const tree: SketchLayerNode = {
      id: 'api-root',
      parentID: null,
      type: 'frame',
      name: 'API 画板',
      left: 0,
      top: 0,
      width: 100,
      height: 100,
      level: 0,
      children: [
        {
          id: 'label',
          parentID: 'api-root',
          type: 'text',
          name: '标题',
          left: 10,
          top: 10,
          width: 50,
          height: 20,
          level: 1,
          children: [],
          font: {
            content: '标题',
            color: { r: 0, g: 0, b: 0, a: 1, value: '#000000' },
            styles: [],
            size: 12,
            spacing: 0,
            spacingPercent: null,
            transform: 0,
          },
        },
        {
          id: 'gear',
          parentID: 'api-root',
          type: 'shape',
          name: '设置图标',
          left: 10,
          top: 50,
          width: 10,
          height: 10,
          level: 1,
          children: [],
        },
      ],
    };

    const { text } = await runAndCollect(
      `
      const stack = document.elementsFromPoint(15, 15);
      console.log(stack[0].lid, stack[0].name, stack[0].type);
      console.log(document.findByText('标题').length);
      console.log(document.artboardElement.querySelectorAll('[name*="设置"]').length);
      console.log(document.findByText('标题'));
      `,
      buildVirtualDOM(tree),
    );

    expect(text).toContain('label');
    expect(text).toContain('标题');
    expect(text).toContain('text');
    expect(text).toContain('1');
    expect(text).toContain('"lid": "label"');
  });

  it('console.crop 使用 1x 底图并按 1x 图层尺寸裁剪', async () => {
    const tree: SketchLayerNode = {
      id: 'crop-root',
      parentID: null,
      type: 'frame',
      left: 0,
      top: 0,
      width: 100,
      height: 100,
      level: 0,
      children: [
        {
          id: 'child',
          parentID: 'crop-root',
          type: 'shape',
          left: 10,
          top: 10,
          width: 20,
          height: 20,
          level: 1,
          children: [],
        },
      ],
    };
    const document = buildVirtualDOM(tree);
    const png = await sharp({
      create: { width: 100, height: 100, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer();
    mockedDownload.mockResolvedValue({
      data: png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer,
      format: 'png',
      mimeType: 'image/png',
      url: boardUrl,
    });

    const { result } = await runAndCollect(
      `await console.crop(document.querySelector('[lid="child"]'));`,
      document,
      boardUrl,
      { designWidth: 100 },
    );
    const image = result.content.find((block) => block.type === 'image');
    if (!image?.data) throw new Error('未返回裁剪图片');
    const metadata = await sharp(Buffer.from(image.data, 'base64')).metadata();

    expect(metadata.width).toBe(20);
    expect(metadata.height).toBe(20);
    expect(mockedDownload).toHaveBeenCalledWith(boardUrl, { designWidth: 100 }, 1);
  });
});
