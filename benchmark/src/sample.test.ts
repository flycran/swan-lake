import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadSample } from './sample';

const directories: string[] = [];

async function writeSample(content: unknown): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'bench-sample-'));
  directories.push(dir);
  const path = join(dir, 'sample.json');
  await writeFile(path, JSON.stringify(content));
  return path;
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('loadSample', () => {
  it('读取单个样本对象', async () => {
    const path = await writeSample({
      id: 'demo',
      design: 'https://lanhuapp.com/web/#/item/project/stage?pid=x',
      prompt: '还原页面',
    });
    await expect(loadSample(path)).resolves.toMatchObject({ id: 'demo' });
  });

  it('拒绝数组形式', async () => {
    const path = await writeSample([{ id: 'demo' }]);
    await expect(loadSample(path)).rejects.toThrow('样本配置必须是单个对象');
  });

  it('拒绝同时缺少或同时提供 prompt 与 promptFile', async () => {
    await expect(loadSample(await writeSample({ id: 'demo', design: 'x' }))).rejects.toThrow(
      '样本缺少 prompt 或 promptFile',
    );
    await expect(
      loadSample(
        await writeSample({ id: 'demo', design: 'x', prompt: 'a', promptFile: 'example.md' }),
      ),
    ).rejects.toThrow('只能提供一个');
  });
});
