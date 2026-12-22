import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchFileTo } from '../transfer';
import {
  type AxurePageMapping,
  collectAssetEntries,
  collectAssets,
  downloadPageAssets,
} from './download';

vi.mock('../transfer', () => ({ fetchFileTo: vi.fn() }));

const mockedFetchFileTo = vi.mocked(fetchFileTo);

let destDir: string;

beforeEach(async () => {
  vi.clearAllMocks();
  destDir = await mkdtemp(path.join(tmpdir(), 'axure-download-'));
});

afterEach(async () => {
  await rm(destDir, { recursive: true, force: true });
});

const mapping: AxurePageMapping = {
  url: 'page.html',
  styles: { 'resources/css/a.css': { sign_md5: 'aaa' } },
  scripts: {
    'data/document.js': { sign_md5: 'bbb' },
    'files/page/data.js': { sign_md5: 'ccc.js' },
  },
  images: { 'images/page/u1.jpg': { sign_md5: 'ddd' } },
  html: { src: 'page.html', sign_md5: 'eee.html' },
  dataJs: { src: 'files/page/data.js', sign_md5: 'ccc.js' },
};

describe('collectAssets', () => {
  it('用对象键展开全部资源，并调用 CDN', () => {
    const assets = collectAssets(mapping);
    expect(assets.map((a) => a.src)).toEqual([
      'resources/css/a.css',
      'data/document.js',
      'files/page/data.js',
      'images/page/u1.jpg',
      'page.html',
    ]);
    expect(assets.find((a) => a.src === 'files/page/data.js')?.url).toBe(
      'https://axure-file.lanhuapp.com/ccc.js',
    );
  });

  it('记录不完整资源，但继续展开可用资源', () => {
    const mapping = {
      url: 'page.html',
      styles: { 'a.css': {} },
      html: { sign_md5: 'eee.html' },
    } as unknown as AxurePageMapping;

    const { assets, invalid } = collectAssetEntries(mapping);
    expect(assets).toEqual([]);
    expect(invalid).toEqual(['styles["a.css"] 缺少 sign_md5', 'html.src 缺失']);
    expect(collectAssets(mapping)).toEqual([]);
  });

  it('同一 src 只保留一次（dataJs 与 scripts 重复）', () => {
    const assets = collectAssets(mapping);
    expect(assets.filter((a) => a.src === 'files/page/data.js')).toHaveLength(1);
  });

  it('支持自定义 CDN 根', () => {
    expect(collectAssets(mapping, 'http://local.test')[0]?.url).toBe('http://local.test/aaa');
  });
});

describe('downloadPageAssets', () => {
  it('拒绝带路径的 sign_md5，不发起请求', async () => {
    const stats = await downloadPageAssets(
      { url: 'x.html', html: { src: 'x.html', sign_md5: '../../evil' } },
      { destDir: '.cache/axure-test', retries: 0 },
    );
    expect(stats.failed).toHaveLength(1);
    expect(stats.failed[0]?.error).toContain('非法 sign_md5');
  });

  it('把不完整资源计入 invalid', async () => {
    const stats = await downloadPageAssets(
      {
        url: 'x.html',
        html: { src: 'x.html' },
      } as unknown as AxurePageMapping,
      { destDir: '.cache/axure-test', retries: 0 },
    );
    expect(stats.total).toBe(0);
    expect(stats.invalid).toEqual(['html 缺少 sign_md5']);
    expect(stats.failed).toHaveLength(0);
  });

  it('已存在非空文件时跳过下载并上报进度', async () => {
    await writeFile(path.join(destDir, 'existing.css'), 'body{}');
    const events: unknown[] = [];

    const stats = await downloadPageAssets(
      { url: 'x.html', html: { src: 'x.html', sign_md5: 'existing.css' } },
      { destDir, onProgress: (event) => events.push(event) },
    );

    expect(stats.skipped).toBe(1);
    expect(stats.downloaded).toBe(0);
    expect(mockedFetchFileTo).not.toHaveBeenCalled();
    expect(events).toEqual([{ type: 'skip', src: 'x.html' }]);
  });

  it('force=true 时重新下载已有文件', async () => {
    await writeFile(path.join(destDir, 'existing.css'), 'body{}');
    mockedFetchFileTo.mockResolvedValue(undefined);
    const events: unknown[] = [];

    const stats = await downloadPageAssets(
      { url: 'x.html', html: { src: 'x.html', sign_md5: 'existing.css' } },
      {
        destDir,
        force: true,
        onProgress: (event) => events.push(event),
      },
    );

    expect(stats.downloaded).toBe(1);
    expect(stats.skipped).toBe(0);
    expect(mockedFetchFileTo).toHaveBeenCalledWith(
      'https://axure-file.lanhuapp.com/existing.css',
      path.resolve(destDir, 'existing.css'),
      expect.any(Object),
    );
    expect(events).toEqual([{ type: 'done', src: 'x.html' }]);
  });

  it('空文件视为未下载，下载失败时记录错误和 fail 进度', async () => {
    await writeFile(path.join(destDir, 'empty.css'), '');
    mockedFetchFileTo.mockRejectedValue(new Error('cdn failed'));
    const events: unknown[] = [];

    const stats = await downloadPageAssets(
      { url: 'x.html', html: { src: 'x.html', sign_md5: 'empty.css' } },
      { destDir, onProgress: (event) => events.push(event) },
    );

    expect(mockedFetchFileTo).toHaveBeenCalled();
    expect(stats.failed).toEqual([{ src: 'x.html', error: 'cdn failed' }]);
    expect(events).toEqual([{ type: 'fail', src: 'x.html', error: 'cdn failed' }]);
  });
});
