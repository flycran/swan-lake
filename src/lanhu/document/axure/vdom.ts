import { parseHTML } from 'linkedom';
import { AXURE_CDN } from '../../api/fetch';
import { formatHtml } from '../../render/format';
import type { AxurePageMapping } from './model';

export interface PageHtmlOptions {
  /** src → sign_md5 */
  index: Map<string, string>;
  /** 页面样式表内容，按顺序拼接 */
  styles: string[];
  cdn?: string;
}

/** 从样式表提取 `#uN` 规则，供逐元素内联 */
function collectRules(styles: string[]): Map<string, string> {
  const rules = new Map<string, string>();
  for (const css of styles) {
    for (const match of css.matchAll(/#(u\d+)\s*\{([^}]*)\}/g)) {
      const id = match[1];
      const body = match[2]?.trim();
      if (id && body) rules.set(id, body.replace(/\s+/g, ' ').trim());
    }
  }
  return rules;
}

/** 把相对资源路径解析成 CDN 绝对地址；解析不了的原样保留 */
function toAbsolute(src: string, index: Map<string, string>, cdn: string): string {
  const clean = src.replace(/^\.?\/*/, '');
  const signMd5 = index.get(clean) ?? index.get(decodeURIComponent(clean));
  return signMd5 ? `${cdn}/${signMd5}` : src;
}

/** 页面 HTML → 可读 HTML：内联样式、去掉脚本、图片与链接改绝对地址 */
export function buildPageHtml(html: string, options: PageHtmlOptions): string {
  const cdn = options.cdn ?? AXURE_CDN;
  const { document } = parseHTML(html);
  const rules = collectRules(options.styles);

  for (const element of document.querySelectorAll('script, link, meta, title')) {
    element.remove();
  }

  for (const element of document.querySelectorAll('[id]')) {
    const rule = rules.get(element.getAttribute('id') ?? '');
    if (!rule) continue;
    const existing = element.getAttribute('style');
    element.setAttribute('style', existing ? `${rule};${existing}` : rule);
  }

  for (const image of document.querySelectorAll('img')) {
    const source = image.getAttribute('data-src') ?? image.getAttribute('src');
    if (source) image.setAttribute('src', toAbsolute(source, options.index, cdn));
    image.removeAttribute('data-src');
  }

  for (const anchor of document.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href') ?? '';
    if (!/^(https?:|#|mailto:|javascript:)/i.test(href)) {
      anchor.setAttribute('href', toAbsolute(href, options.index, cdn));
    }
  }

  return formatHtml(document.body);
}

/** 页面样式在 mapping 里登记的相对路径 */
export function styleSources(mapping: AxurePageMapping): string[] {
  return Object.entries(mapping.styles ?? {}).map(([key, entry]) => entry.src ?? key);
}
