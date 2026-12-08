import { describe, expect, it } from 'vitest';
import { prepareForRender } from './render-input';

const html = `<!DOCTYPE html><html><head>
<script>window.x = 1;</script>
<script>
        var el = document.createElement("link");
        el.href = "//alistatic.lanhuapp.com/axureStyle.css?t="+Math.random();
        el.rel = "stylesheet"
        document.head.appendChild(el);
    </script>
</head><body style="display: none; opacity: 0; margin: 0px;">
<link type="text/css" rel="stylesheet" data-src="data/styles.css">
<script data-src="data/document.js"></script>
<img id="u1_img" data-src="images/page/u1.jpg">
</body></html>`;

describe('prepareForRender', () => {
  it('把 data-src 还原成 src / href', () => {
    const out = prepareForRender(html);
    expect(out).toContain('href="data/styles.css"');
    expect(out).toContain('src="data/document.js"');
    expect(out).toContain('src="images/page/u1.jpg"');
    expect(out).not.toContain('data-src');
  });

  it('删掉 alistatic 注入脚本，保留页面自身脚本', () => {
    const out = prepareForRender(html);
    expect(out).not.toContain('alistatic');
    expect(out).toContain('window.x = 1');
  });

  it('清掉 body 的 display/opacity，但保留其它内联样式', () => {
    const out = prepareForRender(html);
    expect(out).not.toContain('display: none');
    expect(out).not.toContain('opacity: 0');
    expect(out).toContain('margin: 0px');
  });

  it('注入映射桩，且重复调用不会重复注入', () => {
    const once = prepareForRender(html);
    expect(once.match(/lanhu_Axure_Mapping_Data/g)).toHaveLength(1);
    expect(prepareForRender(once).match(/lanhu_Axure_Mapping_Data/g)).toHaveLength(1);
  });
});
