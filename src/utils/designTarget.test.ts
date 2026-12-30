import { describe, expect, it, vi } from 'vitest';

vi.mock('../api/sdk.gen', () => ({ listProjectImages: vi.fn() }));

import { listProjectImages } from '../api/sdk.gen';
import { DuplicateImageNameError, resolveImageTarget } from './designTarget';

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

  it('名称匹配多个时抛出含全部候选 name 与 id 的自定义异常', async () => {
    mockImages(['a', 'a', 'b']);
    const error = await resolveImageTarget({ project_id: 'p', name: 'a' }).catch((e) => e);

    expect(error).toBeInstanceOf(DuplicateImageNameError);
    expect(error.candidates).toEqual([
      { id: 'id-0', name: 'a' },
      { id: 'id-1', name: 'a' },
    ]);
    expect(error.message).toContain('id-0');
    expect(error.message).toContain('id-1');
  });

  it('缺少 id 与 name 时报错', async () => {
    await expect(resolveImageTarget({ project_id: 'p' })).rejects.toThrow('必须传入');
  });
});
