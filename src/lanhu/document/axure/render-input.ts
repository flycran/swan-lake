/**
 * 渲染输入：把蓝湖改写过的页面 HTML 修回浏览器能直接跑的状态。
 *
 * 只服务截图链路，产出是「运行态」，不对外输出。
 * 磁盘上的 HTML 保持 CDN 原文，本函数在读取时应用，不落盘。
 */
import { AXURE_MAPPING_STUB } from './stub';

/** `data-src` 是蓝湖的服务端改写（懒加载），浏览器不认，要还原成真实属性 */
function restoreDataSrc(html: string): string {
  return html
    .replace(/<link([^>]*?)\sdata-src="([^"]+)"([^>]*)>/g, '<link$1 href="$2"$3>')
    .replace(/<script([^>]*?)\sdata-src="([^"]+)"([^>]*)>/g, '<script$1 src="$2"$3>')
    .replace(/<img([^>]*?)\sdata-src="([^"]+)"([^>]*)>/g, '<img$1 src="$2"$3>');
}

/** 蓝湖往每个页面注入的样式表与 postMessage 桥，独立渲染时无意义且会打外网 */
function stripLanhuScripts(html: string): string {
  return html.replace(
    /<script>\s*var el = document\.createElement\("(?:link|script)"\);[\s\S]*?<\/script>/g,
    '',
  );
}

/** 蓝湖用 body 的 display:none/opacity:0 防闪烁，渲染前必须清掉 */
function revealBody(html: string): string {
  return html.replace(/<body([^>]*)>/, (_match, attrs: string) => {
    const cleaned = attrs
      .replace(/style="([^"]*)"/, (_m, style: string) => {
        const kept = style
          .split(';')
          .map((rule) => rule.trim())
          .filter((rule) => rule && !/^(display|opacity)\s*:/.test(rule))
          .join('; ');
        return kept ? `style="${kept}"` : '';
      })
      .trim();
    return cleaned ? `<body ${cleaned}>` : '<body>';
  });
}

/** `data.js` 第一行就调用它；bundle 里没有定义，由查看器注入，这里补最小实现 */
function injectStub(html: string): string {
  if (html.includes('lanhu_Axure_Mapping_Data')) return html;
  const script = `<script>${AXURE_MAPPING_STUB}</script>`;
  if (/<head[^>]*>/i.test(html))
    return html.replace(/<head[^>]*>/i, (head) => `${head}\n${script}`);
  if (/<body[^>]*>/i.test(html)) return html.replace(/<body[^>]*>/i, (body) => `${script}${body}`);
  return script + html;
}

/** 页面 HTML → 可直接渲染的 HTML */
export function prepareForRender(html: string): string {
  let out = restoreDataSrc(html);
  out = stripLanhuScripts(out);
  out = revealBody(out);
  out = injectStub(out);
  return out;
}
