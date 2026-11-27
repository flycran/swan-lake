// 蓝湖前端逆向流水线公共库：chunk 发现/按需下载、Wakaru 解包、bun plugin 兼容层、差分比较。
// 逆向产物一律落在 .reverse/wakaru/<target>/（gitignore，不入库）。
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync, Visitor } from 'oxc-parser';
import {
  type ConvertOptions,
  type DesignSourceKind,
} from '../../src/lanhu/design-convert';

type Convert = (doc: { meta: unknown }, kind: DesignSourceKind, options?: ConvertOptions) => unknown;

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const REVERSE_DIR = join(ROOT, '.reverse');
export const BUNDLE_DIR = join(REVERSE_DIR, 'bundle');
export const WAKARU_DIR = join(REVERSE_DIR, 'wakaru');

// 蓝湖 web chunk：文件名含内容 hash，蓝湖发版后经 discoverChunks 自动解析（结果缓存 .reverse/chunks.json）
export const CHUNKS: Record<string, string> = {
  'design-detail': 'design-detail.c6cca9ef.js',
  vendors: 'vendors.626d46c5.js',
  common: 'common.683ff11f.js',
};
export const CDN_BASE = 'https://lhcdn.lanhuapp.com/web/js';

// Wakaru 解包器固定版本：产物模块命名（module-<原始id>.js）与解包行为依赖其版本
export const WAKARU_VERSION = '1.17.0';

// 逆向目标。d2c = 转换器模块（供 diff 对拍）；inspect = 标注模块（仅解包，供人工分析）。
// 两个模块都只做"下载 chunk + Wakaru 解包"，d2c 的可执行入口由兼容层在加载期注入。
export type ReverseTarget = 'd2c' | 'inspect';

// 各目标需要解包的 chunk（discoverChunks 名单的 key，前缀匹配兜底懒加载 chunk）
const TARGET_CHUNK_KEYS: Record<ReverseTarget, string[]> = {
  d2c: ['design-detail', 'vendors', 'common'],
  inspect: ['inspect'],
};

const targetDir = (target: ReverseTarget) => join(WAKARU_DIR, target);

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
 * 从蓝湖站点自动发现 chunk 文件名（含内容 hash），蓝湖发版后无需手改常量。
 * 依据：index.html 的 window._NewJS 列出核心 chunk；manifest.js 内含 chunkId→name
 * 与 chunkId→hash 两张表，可拼出懒加载 chunk 的文件名。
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

// 按 target 下载所需 chunk；已存在（hash 文件名一致）时跳过
export async function ensureChunks(
  target: ReverseTarget = 'd2c',
  refresh = false,
): Promise<Record<string, string>> {
  mkdirSync(BUNDLE_DIR, { recursive: true });
  let chunks: Record<string, string>;
  try {
    chunks = await discoverChunks(refresh);
  } catch (e) {
    console.warn(`[bundle] 自动发现 chunk 失败，回退内置常量: ${(e as Error).message}`);
    chunks = CHUNKS;
  }
  for (const key of TARGET_CHUNK_KEYS[target]) {
    const file =
      chunks[key] ?? Object.entries(chunks).find(([k]) => k.startsWith(`${key}.`))?.[1];
    if (!file) throw new Error(`chunk 名单中未找到 ${key}`);
    const dest = join(BUNDLE_DIR, file);
    if (!existsSync(dest)) {
      console.log(`[bundle] 下载 ${key}: ${file}`);
      download(`${CDN_BASE}/${file}`, dest);
    }
  }
  return chunks;
}

// Wakaru 解包目标 chunk 集合；产物已存在（含 module-*.js）时跳过，--force 强制重建
export async function ensureUnpacked(target: ReverseTarget = 'd2c', force = false): Promise<void> {
  const outDir = targetDir(target);
  const unpacked = existsSync(outDir) && readdirSync(outDir).some((f) => /^module-.*\.js$/.test(f));
  if (!force && unpacked) return;
  const chunks = await ensureChunks(target, force);
  const inputs = Object.entries(chunks)
    .filter(([key]) =>
      TARGET_CHUNK_KEYS[target].some((k) => key === k || key.startsWith(`${k}.`)),
    )
    .map(([, file]) => join(BUNDLE_DIR, file));
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  console.log(`[wakaru] 解包 ${inputs.length} 个 chunk → ${relative(ROOT, outDir)}`);
  const res = spawnSync(
    'bunx',
    ['-y', `@wakaru/cli@${WAKARU_VERSION}`, ...inputs, '--unpack', '--force', '-o', outDir],
    { stdio: 'inherit', cwd: ROOT },
  );
  // Wakaru 对少数无法安全拆分的模块以非零退出报错，但其余模块产物有效——有产物即视为成功
  const produced = readdirSync(outDir).filter((f) => /^module-.*\.js$/.test(f));
  if (produced.length === 0) {
    throw new Error(`Wakaru 解包失败（无产物，exit=${res.status}）`);
  }
  if (res.status !== 0) {
    console.warn(`[wakaru] 解包存在报错（exit=${res.status}），但已产出 ${produced.length} 个模块，继续`);
  }
}

// 定位 d2c 转换器模块：Wakaru 产物保留原始模块 id，双特征（"d2c-figma" + "sketchPlugin"）
// 在全部产物中唯一命中转换器主体（分发模块只有前者特征）
export function locateConverterModule(dir: string): string {
  const hits = readdirSync(dir)
    .filter((f) => /^module-.*\.js$/.test(f))
    .filter((f) => {
      const src = readFileSync(join(dir, f), 'utf8');
      return src.includes('"d2c-figma"') && src.includes('"sketchPlugin"');
    });
  if (hits.length !== 1) {
    throw new Error(`d2c 转换器定位到 ${hits.length} 个模块（预期 1 个）: ${hits.join(', ')}`);
  }
  return join(dir, hits[0] as string);
}

// 确保 d2c 黑盒就绪：产物已解包则复用并定位转换器，否则完整构建（下载 → 解包 → 定位）
export async function ensureBlackbox(force = false): Promise<string> {
  const dir = targetDir('d2c');
  const unpacked = existsSync(dir) && readdirSync(dir).some((f) => /^module-.*\.js$/.test(f));
  if (force || !unpacked) {
    await ensureUnpacked('d2c', force);
    // 轻量 MANIFEST：记录构建时的 chunk 版本，供发版后对比
    const chunks = await discoverChunks(force).catch(() => CHUNKS);
    writeFileSync(
      join(dir, 'MANIFEST.json'),
      `${JSON.stringify({ generatedAt: new Date().toISOString(), chunks }, null, 2)}\n`,
    );
  }
  return locateConverterModule(dir);
}

// 快速预判断：无相关关键词的模块无需 AST 分析（多数产物是纯 ESM，零开销直通）
const COMPAT_CANDIDATE_RE = /\b(?:module|exports|require|import|export)\b/;

interface CompatPlan {
  /** 真引用 module/exports 标识符 → 需要注入 CJS 变量 */
  injectCjsVars: boolean;
  /** 需追加 live-binding 默认导出 */
  appendDefault: boolean;
  /** 裸 id require 的字面量位置 → 精确替换 */
  rewrites: Array<{ start: number; end: number; replacement: string }>;
}

/**
 * 解析产物模块，判定兼容层要做的动作。返回 null 表示无需处理。
 * 用 oxc-parser（bun 同源）解析：正则无法区分字符串字面量/注释里的假命中，
 * 而错判 "export default" 会导致漏追加默认导出、错改字符串会污染产物。
 * lang 固定 jsx：Wakaru 的反编译规则会把 hostCreateElement 之类还原成 JSX 代码。
 */
function planCompat(path: string, src: string, moduleFile: Map<string, string>): CompatPlan | null {
  if (!COMPAT_CANDIDATE_RE.test(src)) return null;

  let result;
  try {
    result = parseSync(path, src, { lang: 'jsx', sourceType: 'module' });
  } catch {
    return null;
  }
  // 解析失败：保守不动（bun 原生行为兜底）
  if (result.errors.some((e) => e.severity === 'Error')) return null;

  // ESM 判定证据只认 import/export 语句：import.meta 不算（bun 实测仍按 CJS 加载）
  const isEsm = result.module.staticImports.length > 0 || result.module.staticExports.length > 0;
  if (!isEsm) return null;

  const hasDefault = result.module.staticExports.some((s) =>
    s.entries.some((e) => e.exportName.kind === 'Default'),
  );

  let refsCjsVars = false;
  const rewrites: CompatPlan['rewrites'] = [];
  new Visitor({
    Identifier(node) {
      if (node.name === 'module' || node.name === 'exports') refsCjsVars = true;
    },
    CallExpression(node) {
      const callee = node.callee;
      if (callee.type !== 'Identifier' || callee.name !== 'require') return;
      const arg = node.arguments[0];
      if (!arg || arg.type !== 'Literal' || typeof arg.value !== 'string') return;
      const target = moduleFile.get(arg.value);
      if (!target) return;
      const rel = relative(dirname(path), target);
      rewrites.push({
        start: arg.start,
        end: arg.end,
        replacement: JSON.stringify(rel.startsWith('.') ? rel : `./${rel}`),
      });
    },
  }).visit(result.program);

  return {
    injectCjsVars: refsCjsVars,
    appendDefault: refsCjsVars && !hasDefault,
    rewrites,
  };
}

// Wakaru 产物兼容层（bun runtime plugin）：产物按原始形态直接加载，加载期注入 CJS 变量。
// bun 判定规则（实测）：.js 含 import/export 声明 → ESM（require 注入可用，module 不可用）；
// 无声明 → CJS（module/exports/require 全注入）。混合体 = ESM 判定 + body 引用 module，
// 注入 module/exports 即修复；默认导出用 live binding 追加（export default 表达式是值快照）。
export function registerWakaruCompat(dir: string): void {
  const moduleFile = new Map<string, string>();
  for (const f of readdirSync(dir)) {
    const m = /^module-([\w$+]+)\.js$/.exec(f);
    if (m) moduleFile.set(m[1]!, join(dir, f));
  }

  Bun.plugin({
    name: 'wakaru-compat',
    setup(build) {
      build.onLoad({ filter: /wakaru[\\/](d2c|inspect)[\\/]module-.*\.js$/ }, (args) => {
        const src = readFileSync(args.path, 'utf8');
        const plan = planCompat(args.path, src, moduleFile);
        if (!plan) return { contents: src, loader: 'js' };

        let out = src;
        // 裸 id 改写从后往前应用，避免前序替换使后续偏移失效
        for (const r of plan.rewrites.sort((a, b) => b.start - a.start)) {
          out = out.slice(0, r.start) + r.replacement + out.slice(r.end);
        }
        if (plan.injectCjsVars) {
          out = `var module = { exports: {} };\nvar exports = module.exports;\n${out}`;
        }
        if (plan.appendDefault) {
          out += `\nlet __cjs_default__;\nexport { __cjs_default__ as default };\n__cjs_default__ = module.exports;\n`;
        }
        return { contents: out, loader: 'js' };
      });
    },
  });
}

// 加载 d2c 黑盒转换器入口（须先 ensureBlackbox + registerWakaruCompat）
export async function loadConverter(converterPath: string): Promise<Convert> {
  registerWakaruCompat(dirname(converterPath));
  const mod = (await import(converterPath)) as { c?: unknown };
  if (typeof mod.c !== 'function') {
    throw new Error(`黑盒转换器 ${converterPath} 未导出函数 c`);
  }
  return mod.c as Convert;
}

// —— 差分比较 ——
// 与差分基准同一表示（NaN/undefined 序列化时统一为 null）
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
