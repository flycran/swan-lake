import { describe, expect, it } from 'vitest';
import { buildPageHtml } from './vdom';

const html = `<html><head><script>var a=1</script></head>
<body style="display: none;">
  <div id="u1"><div id="u1_text"><p><span>推荐</span></p></div></div>
  <img id="u2_img" data-src="images/page/u2.png">
  <a href="other.html">去别处</a>
</body></html>`;

const index = new Map([
  ['images/page/u2.png', 'aaa.png'],
  ['other.html', 'bbb.html'],
]);

describe('buildPageHtml', () => {
  it('内联 #uN 规则并保留文本', () => {
    const out = buildPageHtml(html, { index, styles: ['#u1 { left: 10px; top: 20px; }'] });
    expect(out).toContain('style="left: 10px; top: 20px;"');
    expect(out).toContain('推荐');
  });

  it('去掉脚本，图片与链接改为 CDN 绝对地址', () => {
    const out = buildPageHtml(html, { index, styles: [] });
    expect(out).not.toContain('<script');
    expect(out).toContain('src="https://axure-file.lanhuapp.com/aaa.png"');
    expect(out).toContain('href="https://axure-file.lanhuapp.com/bbb.html"');
  });
});
