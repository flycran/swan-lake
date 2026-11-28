import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { convertDesignSource } from '../design/convert';
import { buildLayerTree, flattenLayerTree, type SketchLayerNode } from '../design/tree';
import { cropLayers } from './crop';

const board = readFileSync(new URL('../../../mocks/FigmaCover.png', import.meta.url));
const root = buildLayerTree(
  convertDesignSource(
    JSON.parse(readFileSync(new URL('../../../mocks/figma_json.json', import.meta.url), 'utf8')),
    'd2c-figma',
  ),
);
const child = flattenLayerTree(root).find(
  (node) =>
    node !== root &&
    node.id &&
    (node.width ?? 0) > 0 &&
    (node.height ?? 0) > 0 &&
    (node.left ?? 0) >= 0 &&
    (node.top ?? 0) >= 0,
) as SketchLayerNode;

describe('cropLayers', () => {
  it('整张画板截取为底图原尺寸', async () => {
    const meta = await sharp(board).metadata();
    const [full] = await cropLayers(board, root, [root.id as string]);

    expect([full?.width, full?.height]).toEqual([meta.width, meta.height]);
  });

  it('子图层按画板比例截取，保持原始宽高比', async () => {
    const [out] = await cropLayers(board, root, [child.id as string]);

    expect((out?.width as number) / (out?.height as number)).toBeCloseTo(
      (child.width as number) / (child.height as number),
      1,
    );
  });

  it('越界时按底图边界裁剪', async () => {
    const edge = {
      id: 'edge',
      level: 1,
      children: [],
      left: 90,
      top: 90,
      width: 30,
      height: 40,
    } as SketchLayerNode;
    const small = {
      id: 'root',
      level: 0,
      width: 100,
      height: 100,
      children: [edge],
    } as SketchLayerNode;
    const png = await sharp({
      create: { width: 200, height: 200, channels: 4, background: '#fff' },
    })
      .png()
      .toBuffer();

    const [out] = await cropLayers(png, small, ['edge']);

    expect([out?.width, out?.height]).toEqual([20, 20]);
  });

  it('请求命中重复 id 时报错', async () => {
    const snapshot = (left: number) =>
      ({
        id: 'dup',
        level: 1,
        children: [],
        left,
        top: 0,
        width: 10,
        height: 10,
      }) as SketchLayerNode;
    const board = {
      id: 'root',
      level: 0,
      width: 100,
      height: 100,
      children: [snapshot(0), snapshot(20)],
    } as SketchLayerNode;
    const png = await sharp({
      create: { width: 100, height: 100, channels: 4, background: '#fff' },
    })
      .png()
      .toBuffer();

    await expect(cropLayers(png, board, ['dup'])).rejects.toThrow();
  });
});
