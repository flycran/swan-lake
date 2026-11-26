// 蓝湖前端逆向流水线的公共库：chunk 下载、webpack 模块提取、依赖闭包解析、深度差分。
// 本目录脚本自身入库，产出一律落在 .reverse/（gitignore，不入库）。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const REVERSE_DIR = join(ROOT, '.reverse');
export const BUNDLE_DIR = join(REVERSE_DIR, 'bundle');
export const WEBCRACK_DIR = join(REVERSE_DIR, 'webcrack');
export const GOLDEN_DIR = join(REVERSE_DIR, 'golden');
export const FIXTURES_DIR = join(REVERSE_DIR, 'fixtures');
export const EXPECTED_DIR = join(REVERSE_DIR, 'expected');

// 蓝湖 web chunk：文件名含内容 hash，蓝湖发版后需更新（或经 bundle 内引用自动发现）
export const CHUNKS: Record<string, string> = {
  'design-detail': 'design-detail.23049144.js',
  vendors: 'vendors.626d46c5.js',
  common: 'common.056da361.js',
};
export const CDN_BASE = 'https://lhcdn.lanhuapp.com/web/js';

// 拆包结果依赖 webcrack 的模块切分与命名，版本漂移会改变产物结构，故固定版本
export const WEBCRACK_VERSION = '2.16.0';

export function download(url: string, dest: string): void {
  mkdirSync(dirname(dest), { recursive: true });
  const res = spawnSync('curl', ['-sS', '-f', '-o', dest, url], { stdio: 'inherit' });
  if (res.status !== 0) throw new Error(`下载失败: ${url}`);
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`);
  return res.text();
}

/**
 * 从蓝湖站点自动发现 chunk 文件名（含内容 hash），避免发版后手改常量。
 * 依据：index.html 的 window._NewJS 列出核心 chunk；manifest.js 内含 chunkId→name
 * 与 chunkId→hash 两张表，可拼出懒加载 chunk（design-detail）的文件名。
 * 结果缓存到 .reverse/chunks.json，refresh 时重取。
 */
export async function discoverChunks(refresh = false): Promise<Record<string, string>> {
  const cacheFile = join(REVERSE_DIR, 'chunks.json');
  if (!refresh && existsSync(cacheFile)) {
    return JSON.parse(readFileSync(cacheFile, 'utf8')) as Record<string, string>;
  }

  const html = await fetchText('https://lanhuapp.com/web/index.html');
  const newJsMatch = /window\._NewJS=\[([^\]]+)\]/.exec(html);
  if (!newJsMatch?.[1]) throw new Error('index.html 中未找到 window._NewJS');
  const coreFiles = [...newJsMatch[1].matchAll(/js\/([^"']+\.js)/g)].map((m) => m[1] as string);

  const chunks: Record<string, string> = {};
  for (const file of coreFiles) {
    const key = file.replace(/\.[0-9a-f]{8}\.js$/, '');
    chunks[key] = file;
  }

  // 懒加载 chunk：经 manifest.js 的两张映射表还原文件名
  const manifestFile = coreFiles.find((f) => f.startsWith('manifest.'));
  if (!manifestFile) throw new Error('index.html 的 _NewJS 中缺 manifest chunk');
  const manifestSrc = await fetchText(`${CDN_BASE}/${manifestFile}`);
  const tables = [...manifestSrc.matchAll(/\{((?:\d+:["'][^"']*["'],?)+)\}/g)].map(
    (m) => m[1] as string,
  );
  if (tables.length < 2) throw new Error('manifest.js 中未找到 chunkId→name/hash 映射表');
  const parseTable = (t: string): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const m of t.matchAll(/(\d+):["']([^"']*)["']/g)) out[m[1] as string] = m[2] as string;
    return out;
  };
  const names = parseTable(tables[0] as string);
  const hashes = parseTable(tables[1] as string);
  for (const [id, hash] of Object.entries(hashes)) {
    const name = names[id] ?? id;
    chunks[name] = `${name}.${hash}.js`;
  }

  mkdirSync(REVERSE_DIR, { recursive: true });
  writeFileSync(cacheFile, `${JSON.stringify(chunks, null, 2)}\n`);
  return chunks;
}

export async function ensureBundles(refresh = false): Promise<Record<string, string>> {
  mkdirSync(BUNDLE_DIR, { recursive: true });
  let chunks: Record<string, string>;
  try {
    chunks = await discoverChunks(refresh);
  } catch (e) {
    console.warn(`[bundle] 自动发现 chunk 失败，回退内置常量: ${(e as Error).message}`);
    chunks = CHUNKS;
  }
  const wanted = ['design-detail', 'vendors', 'common', ...Object.keys(chunks)];
  for (const key of new Set(wanted)) {
    const file = chunks[key];
    if (!file) continue;
    const dest = join(BUNDLE_DIR, file);
    if (!existsSync(dest)) {
      console.log(`[bundle] 下载 ${key}: ${file}`);
      download(`${CDN_BASE}/${file}`, dest);
    }
  }
  return chunks;
}

// 解包 bundle；产物已存在时跳过，--force 强制重跑
export async function ensureWebcrack(force = false): Promise<void> {
  const entry = join(WEBCRACK_DIR, 'design-detail');
  const chunks = await discoverChunks(force).catch(() => CHUNKS);
  const target = join(entry, 'LWKQ.js');
  if (!force && existsSync(target)) return;
  await ensureBundles();
  mkdirSync(WEBCRACK_DIR, { recursive: true });
  console.log('[webcrack] 拆包 design-detail（约 1-2 分钟）');
  const res = spawnSync(
    'npx',
    [
      '-y',
      `webcrack@${WEBCRACK_VERSION}`,
      join(BUNDLE_DIR, chunks['design-detail'] as string),
      '-o',
      entry,
    ],
    { stdio: 'inherit' },
  );
  if (res.status !== 0) throw new Error('webcrack 拆包失败');
}

// 定位 d2c 转换器模块：独有特征是内部模型构造代码（type: "sketchPlugin" 字面量）。
// deobfuscated.js 是 webcrack 的全量汇总产物，c2ml.js 只有分发调用，均不含该组合。
export function locateConverterModule(): string {
  const entry = join(WEBCRACK_DIR, 'design-detail');
  const hits = readdirRecursive(entry).filter((f) => {
    if (!f.endsWith('.js') || f.endsWith('deobfuscated.js')) return false;
    const src = readFileSync(f, 'utf8');
    return src.includes('"d2c-figma"') && src.includes('"sketchPlugin"');
  });
  if (hits.length !== 1) {
    throw new Error(`d2c 转换器定位到 ${hits.length} 个模块（预期 1 个）: ${hits.join(', ')}`);
  }
  return hits[0] as string;
}

function readdirRecursive(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSafe(dir)) {
    const p = join(dir, name);
    if (statIsDir(p)) out.push(...readdirRecursive(p));
    else out.push(p);
  }
  return out;
}

function readdirSafe(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function statIsDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

// 解析模块源码里的 require 目标，返回无后缀模块 id（"./X.js" → "X"）
export function parseRequires(src: string): string[] {
  const out: string[] = [];
  const re = /require\((?:\/\*webcrack:missing\*\/)?"(\.\/[^"]+\.js)"\)/g;
  for (const m of src.matchAll(re)) {
    const g = m[1];
    if (g) out.push(g.slice(2).replace(/\.js$/, ''));
  }
  return out;
}

// 在全部 chunk 里按 webpack 模块定义提取 "mid:function(...){...}"（大括号配对，跳过字符串字面量）。
// 同时保留原始形参名：模块体按形参名引用（如 NLly 用 (e,t,n) 而 vendors helper 用 (t,e)），包装时必须一致。
export function extractModuleDef(
  mid: string,
): { file: string; body: string; params: string[] } | null {
  for (const file of readdirSafe(BUNDLE_DIR).filter((f) => f.endsWith('.js'))) {
    const src = readFileSync(join(BUNDLE_DIR, file), 'utf8');
    const head = findModuleHead(src, mid);
    if (head < 0) continue;
    const openParen = src.indexOf('(', head);
    const closeParen = src.indexOf(')', openParen);
    if (openParen < 0 || closeParen < 0) continue;
    const params = src
      .slice(openParen + 1, closeParen)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const bodyStart = src.indexOf('{', closeParen);
    const end = matchBrace(src, bodyStart);
    return { file, body: src.slice(bodyStart + 1, end), params };
  }
  return null;
}

function findModuleHead(src: string, mid: string): number {
  const m = new RegExp(`${escapeRe(mid)}\\s*:\\s*function\\s*\\(`).exec(src);
  return m ? m.index : -1;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 与提取器同款的大括号配对（考虑字符串字面量与转义）
function matchBrace(src: string, openIdx: number): number {
  let depth = 0;
  let inStr: string | null = null;
  for (let i = openIdx; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === inStr) inStr = null;
    } else if (c === '"' || c === "'" || c === '`') {
      inStr = c;
    } else if (c === '{') {
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  throw new Error('大括号配对失败：bundle 结构异常');
}

// 把 webpack 模块体包装成可直接 require 的 CJS：按原始形参名传参 + n.d 的 mini runtime。
// webpack 形参位置约定：0=module、1=exports、2=require。
export function wrapWebpackModule(mid: string, body: string, params = ['t', 'e', 'n']): string {
  return `\
// webpack 模块 ${mid}（提取自蓝湖 chunk），mini runtime 包装 —— 本地黑盒，勿提交仓库
var module_ = { exports: {} };
function __webpack_require__() { throw new Error('模块 ${mid} 出现未解析的内部依赖'); }
__webpack_require__.d = function (exports, name, getter) {
  if (!Object.prototype.hasOwnProperty.call(exports, name)) {
    Object.defineProperty(exports, name, { enumerable: true, get: getter });
  }
};
(function (${params.join(', ')}) {${body}})(module_, module_.exports, __webpack_require__);
module.exports = module_.exports;
`;
}

// webcrack 输出的模块是 ESM（export function ...），且残留 require()。转成 CJS 以便
// createRequire 加载：剥离 export 前缀、把 require 目标改成 .cjs、末尾汇总命名导出。
export function toCJSModule(source: string): { code: string; exported: string[] } {
  const exported: string[] = [];
  let code = source.replace(
    /^export\s+(function|var|let|const|class)\s+([A-Za-z_$][\w$]*)/gm,
    (_m, kind: string, name: string) => {
      exported.push(name);
      return `${kind} ${name}`;
    },
  );
  code = code.replace(/^export\s*\{([^}]*)\};?/gm, (_m, list: string) => {
    for (const part of list.split(',')) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop()
        ?.trim();
      if (name) exported.push(name);
    }
    return '';
  });
  // require 目标统一指向 .cjs
  code = code.replace(
    /require\((\/\*webcrack:missing\*\/)?"(\.\/[^"]+)\.js"\)/g,
    (_m, c, p) => `require(${c ?? ''}"${p}.cjs")`,
  );
  const unique = [...new Set(exported)];
  code += `\nmodule.exports = { ${unique.join(', ')} };\n`;
  return { code, exported: unique };
}

// 递归收集转换器的依赖闭包：webcrack 已拆出的直接拷贝，缺失的从 chunk 提取包装
export function collectClosure(converterPath: string, destDir: string): string[] {
  const copied: string[] = [];
  const queue = [{ id: basenameId(converterPath), path: converterPath }];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const item = queue.pop() as { id: string; path: string };
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const src = readFileSync(item.path, 'utf8');
    const cjs = toCJSModule(src);
    writeFileSync(join(destDir, `${item.id}.cjs`), cjs.code);
    copied.push(item.id);
    for (const dep of parseRequires(src)) {
      if (seen.has(dep)) continue;
      const depPath = join(dirname(item.path), `${dep}.js`);
      if (existsSync(depPath)) {
        queue.push({ id: dep, path: depPath });
        continue;
      }
      const def = extractModuleDef(dep);
      if (!def) throw new Error(`依赖模块 ${dep} 在所有 chunk 中都未找到`);
      console.log(`[closure] 从 ${def.file} 提取缺失依赖: ${dep}（形参 ${def.params.join(',')}）`);
      writeFileSync(join(destDir, `${dep}.cjs`), wrapWebpackModule(dep, def.body, def.params));
      copied.push(dep);
    }
  }
  return copied;
}

// 从 golden 目录加载黑盒转换器入口（CJS，跨 bun/node/vitest 通用）
export function loadGoldenConverter(): (doc: unknown, kind: string, options?: unknown) => unknown {
  const manifest = JSON.parse(readFileSync(join(GOLDEN_DIR, 'MANIFEST.json'), 'utf8')) as {
    converterModule: string;
  };
  const id = manifest.converterModule.replace(/\.cjs$/, '');
  const require = createRequire(import.meta.url);
  const mod = require(join(GOLDEN_DIR, `${id}.cjs`)) as { c?: unknown };
  if (typeof mod.c !== 'function') {
    throw new Error(`黑盒转换器 ${id}.cjs 未导出函数 c，依赖闭包不完整`);
  }
  return mod.c as (doc: unknown, kind: string, options?: unknown) => unknown;
}

function basenameId(p: string): string {
  return (p.split('/').pop() ?? p).replace(/\.js$/, '');
}

// —— 差分比较 ——

// JSON 往返规范化：与差分基准同一表示（NaN/undefined 序列化时统一为 null）
export function normalizeJSON(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

// 返回差异路径列表（数组有序、对象键序无关），最多 limit 条。
// 包含语义：expected 的每个字段必须在 actual 中逐值相等；actual 携带的额外字段
// （如转换器补全的 parentID）不视为差异。
export function deepDiff(expected: unknown, actual: unknown, path = '$', limit = 20): string[] {
  const out: string[] = [];
  const walk = (x: unknown, y: unknown, p: string): void => {
    if (out.length >= limit) return;
    if (x === y) return;
    if (Number.isNaN(x) && Number.isNaN(y)) return;
    if (Array.isArray(x) && Array.isArray(y)) {
      if (x.length !== y.length) {
        out.push(`${p}: 数组长度 ${x.length} ≠ ${y.length}`);
        return;
      }
      for (let i = 0; i < x.length; i++) walk(x[i], y[i], `${p}[${i}]`);
      return;
    }
    if (x && y && typeof x === 'object' && typeof y === 'object') {
      const xo = x as Record<string, unknown>;
      const yo = y as Record<string, unknown>;
      // 只遍历 expected 的键：actual 的额外字段是许可的补全
      for (const k of Object.keys(xo)) walk(xo[k], yo[k], `${p}.${k}`);
      return;
    }
    out.push(`${p}: ${show(x)} ≠ ${show(y)}`);
  };
  walk(expected, actual, path);
  return out;
}

function show(v: unknown): string {
  if (typeof v === 'string') return JSON.stringify(v.length > 60 ? `${v.slice(0, 60)}…` : v);
  return String(v);
}
