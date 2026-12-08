import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { resampleRaster } from './resample';

function sample(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 4, background: '#ff0000' },
  })
    .png()
    .toBuffer();
}

describe('resampleRaster', () => {
  it('2x 直接返回原始数据', async () => {
    const data = await sample(100, 50);
    const out = await resampleRaster(data, 2);

    expect(out.data).toBe(data);
    expect([out.width, out.height]).toEqual([100, 50]);
  });

  it('1x 重采样为一半尺寸（源按 2x 计）', async () => {
    const out = await resampleRaster(await sample(101, 51), 1);

    expect([out.width, out.height]).toEqual([51, 26]);
    expect(await sharp(out.data).metadata()).toMatchObject({ width: 51, height: 26 });
  });

  it('4x 源缩到 2x：factor = 目标 / 源倍率', async () => {
    const out = await resampleRaster(await sample(400, 200), 2, 4);

    expect([out.width, out.height]).toEqual([200, 100]);
    expect(await sharp(out.data).metadata()).toMatchObject({
      format: 'png',
      width: 200,
      height: 100,
    });
  });

  it('2x 源放到 3x', async () => {
    const out = await resampleRaster(await sample(200, 100), 3, 2);

    expect([out.width, out.height]).toEqual([300, 150]);
  });

  it('非图片字节报错', async () => {
    await expect(resampleRaster(Buffer.from('nope'), 2)).rejects.toThrow('无法读取图片元数据');
  });

  it('非法倍率报错', async () => {
    await expect(resampleRaster(await sample(10, 10), 0)).rejects.toThrow('倍率必须为正数');
  });
});
