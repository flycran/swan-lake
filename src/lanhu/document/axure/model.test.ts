import { describe, expect, it } from 'vitest';
import { parseAxurePageMapping } from './model';

const valid = {
  url: '发现-推荐.html',
  styles: { 'data/styles.css': { sign_md5: 'aaa' } },
  scripts: { 'files/page/data.js': { src: 'files/page/data.js', sign_md5: 'bbb.js' } },
  images: { 'images/page/u1.jpg': { sign_md5: 'ccc' } },
  html: { src: '发现-推荐.html', sign_md5: 'ddd.html' },
  dataJs: { src: 'files/page/data.js', sign_md5: 'bbb.js' },
};

describe('parseAxurePageMapping', () => {
  it('接受完整 mapping，并忽略未声明的噪声字段', () => {
    const parsed = parseAxurePageMapping({ ...valid, extra: 1 });
    expect(parsed.url).toBe('发现-推荐.html');
    expect(parsed.html?.sign_md5).toBe('ddd.html');
  });

  it('缺少 url 时报错', () => {
    expect(() => parseAxurePageMapping({ ...valid, url: undefined })).toThrow(/缺少 url/);
  });

  it('资源缺少 sign_md5 时报错并指出位置', () => {
    expect(() => parseAxurePageMapping({ ...valid, styles: { 'a.css': {} } })).toThrow(
      /styles\["a\.css"\] 缺少 sign_md5/,
    );
  });

  it('没有任何资源时报错', () => {
    expect(() => parseAxurePageMapping({ url: 'x.html' })).toThrow(/没有任何资源/);
  });

  it('不是对象时报错', () => {
    expect(() => parseAxurePageMapping([])).toThrow(/不是对象/);
  });
});
