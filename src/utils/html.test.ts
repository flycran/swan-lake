import { describe, expect, it } from 'vitest';
import { decodeHtmlEntities, escapeHtml } from './html';

describe('decodeHtmlEntities', () => {
  it('还原命名实体、十进制实体与十六进制实体', () => {
    expect(decodeHtmlEntities('&lt;组 &amp; 层&gt; &quot;A&quot; &#39;B&#39; &#65; &#x42;')).toBe(
      `<组 & 层> "A" 'B' A B`,
    );
  });

  it('先解数字实体再解 &amp;，不会把 &amp;lt; 解成标签', () => {
    expect(decodeHtmlEntities('&amp;lt;')).toBe('&lt;');
  });
});

describe('escapeHtml', () => {
  it('转义文本与双引号属性值', () => {
    expect(escapeHtml(`<a href="x">&`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;');
  });
});
