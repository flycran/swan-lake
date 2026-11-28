import { describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({ listProjectImages: vi.fn() }));

import { listProjectImages } from '../api';
import { resolveImageTarget } from './designTarget';

const mocked = vi.mocked(listProjectImages);

function mockImages(names: string[]): void {
  mocked.mockResolvedValue({
    data: {
      code: '00000',
      msg: 'success',
      data: {
        name: 'P',
        images: names.map((name, index) => ({ id: `id-${index}`, name })),
      },
    },
  } as never);
}

describe('resolveImageTarget', () => {
  it('image_id 优先，不查询列表', async () => {
    await expect(
      resolveImageTarget({ project_id: 'p', image_id: 'x', name: 'a' }),
    ).resolves.toEqual({ imageId: 'x' });
    expect(mocked).not.toHaveBeenCalled();
  });

  it('按名称唯一匹配', async () => {
    mockImages(['a', 'b']);
    await expect(resolveImageTarget({ project_id: 'p', name: 'b' })).resolves.toEqual({
      imageId: 'id-1',
      name: 'b',
    });
  });

  it('名称匹配多个时报错', async () => {
    mockImages(['a', 'a']);
    await expect(resolveImageTarget({ project_id: 'p', name: 'a' })).rejects.toThrow('不唯一');
  });

  it('缺少 id 与 name 时报错', async () => {
    await expect(resolveImageTarget({ project_id: 'p' })).rejects.toThrow('必须传入');
  });
});
