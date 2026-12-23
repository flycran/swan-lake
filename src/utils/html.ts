/**
 * HTML 文本与属性值处理。
 *
 * 这里的函数只做字符串替换，不依赖 DOM，服务端与浏览器都可直接使用。
 */

/** 实体解码：把蓝湖返回的 HTML 实体还原成真实字符。 */
export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => char(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => char(Number.parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** HTML 转义：文本内容和双引号属性值都可安全插入。 */
export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function char(value: number): string {
  return String.fromCodePoint(value);
}
