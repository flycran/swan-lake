import { parseHTML } from 'linkedom';
import { ToolResult } from '../../../tool-result';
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

/** 非本地相对路径；这些路径不需要进入文档资源索引 */
function isExternalReference(src: string): boolean {
  return /^(https?:|data:|#|mailto:|javascript:)/i.test(src);
}

/** Axure 会隐藏 body 防闪烁；静态导出必须移除隐藏样式，否则结果是空白 */
function revealBody(document: Document) {
  const style = document.body?.getAttribute('style');
  if (!style) return;

  const kept = style
    .split(';')
    .map((rule) => rule.trim())
    .filter((rule) => rule && !/^(display|opacity)\s*:/.test(rule))
    .join('; ');
  if (kept) document.body?.setAttribute('style', kept);
  else document.body?.removeAttribute('style');
}

/** 把相对资源路径解析成 CDN 绝对地址；解析不了的原样保留并上报 */
function toAbsolute(
  src: string,
  index: Map<string, string>,
  cdn: string,
  unresolvedResources: string[],
): string {
  const clean = src.replace(/^\.?\/*/, '');
  const signMd5 = index.get(clean) ?? index.get(decodeURIComponent(clean));
  if (signMd5) return `${cdn}/${signMd5}`;
  if (!isExternalReference(src)) unresolvedResources.push(src);
  return src;
}

/** 页面 HTML → 可读 HTML：去掉脚本，图片与链接改绝对地址 */
export function buildPageHtml(html: string, options: PageHtmlOptions): string {
  const cdn = options.cdn ?? AXURE_CDN;
  const { document } = parseHTML(html);
  const unresolvedResources: string[] = [];
  revealBody(document);

  for (const element of document.querySelectorAll('script, link, meta, title')) {
    element.remove();
  }

  if (options.styles.length > 0) {
    const style = document.createElement('style');
    style.textContent = options.styles.join('\n\n');
    document.head?.append(style);
  }

  for (const image of document.querySelectorAll('img')) {
    const source = image.getAttribute('data-src') ?? image.getAttribute('src');
    if (source) {
      image.setAttribute('src', toAbsolute(source, options.index, cdn, unresolvedResources));
    }
    image.removeAttribute('data-src');
  }

  for (const anchor of document.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href') ?? '';
    if (!/^(https?:|#|mailto:|javascript:)/i.test(href)) {
      anchor.setAttribute('href', toAbsolute(href, options.index, cdn, unresolvedResources));
    }
  }

  if (unresolvedResources.length > 0) {
    ToolResult.notice(
      `以下资源未在页面 mapping 中找到，已保留原路径：\n${unresolvedResources
        .map((source) => `- ${source}`)
        .join('\n')}`,
    );
  }
  return formatHtml(document.documentElement);
}

/** 页面样式在 mapping 里登记的相对路径 */
export function styleSources(mapping: AxurePageMapping): string[] {
  return Object.keys(mapping.styles ?? {});
}
