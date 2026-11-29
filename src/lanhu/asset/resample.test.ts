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

  it('1x 重采样为一半尺寸', async () => {
    const out = await resampleRaster(await sample(101, 51), 1);

    expect([out.width, out.height]).toEqual([51, 26]);
    expect(await sharp(out.data).metadata()).toMatchObject({ width: 51, height: 26 });
  });

  it('非法倍率报错', async () => {
    await expect(resampleRaster(await sample(10, 10), 0)).rejects.toThrow('倍率必须为正数');
  });
});
