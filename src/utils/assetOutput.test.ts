import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sanitizeFileName, TEMP_NAMESPACE, writeTempAsset } from './assetOutput';

const HASH = /-[0-9a-f]{12}(?:\.[A-Za-z0-9.]*)?$/;

describe('sanitizeFileName', () => {
  it('替换路径分隔符与特殊字符，并附加原始名哈希', () => {
    expect(sanitizeFileName('a/b:c?.png')).toMatch(/^a-b-c-[0-9a-f]{12}\.png$/);
    expect(sanitizeFileName('../evil.png')).toMatch(/^\.\.-evil-[0-9a-f]{12}\.png$/);
  });

  it('清洗结果相同的不同原名不会撞名', () => {
    expect(sanitizeFileName('a:b.png')).not.toBe(sanitizeFileName('a?b.png'));
  });

  it('空名称回退为 asset', () => {
    expect(sanitizeFileName('///')).toMatch(/^asset-[0-9a-f]{12}$/);
  });

  it('哈希稳定，同一原名重复清洗得到同一结果', () => {
    expect(sanitizeFileName('a:b.png')).toBe(sanitizeFileName('a:b.png'));
    expect(sanitizeFileName('a:b.png')).toMatch(HASH);
  });
});

describe('writeTempAsset', () => {
  it('写入系统临时目录的 swan-lake 命名空间', async () => {
    const data = new TextEncoder().encode('abc');
    const filePath = await writeTempAsset('test:asset.png', {
      data,
      mimeType: 'image/png',
    });

    try {
      expect(filePath).toBe(
        path.join(tmpdir(), TEMP_NAMESPACE, sanitizeFileName('test:asset.png')),
      );
      expect(path.basename(filePath)).toMatch(/^test-asset-[0-9a-f]{12}\.png$/);
      expect(await readFile(filePath, 'utf8')).toBe('abc');
    } finally {
      await rm(filePath, { force: true });
    }
  });
});
