import { describe, expect, it } from 'vitest';
import { type AxurePageMapping, collectAssets, downloadPageAssets } from './download';

const mapping: AxurePageMapping = {
  url: 'page.html',
  styles: { 'resources/css/a.css': { sign_md5: 'aaa' } },
  scripts: {
    'data/document.js': { sign_md5: 'bbb' },
    'files/page/data.js': { src: 'files/page/data.js', sign_md5: 'ccc.js' },
  },
  images: { 'images/page/u1.jpg': { sign_md5: 'ddd' } },
  html: { src: 'page.html', sign_md5: 'eee.html' },
  dataJs: { src: 'files/page/data.js', sign_md5: 'ccc.js' },
};

describe('collectAssets', () => {
  it('展开全部资源，entry.src 优先于键，并调用 CDN', () => {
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
});
