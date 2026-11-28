// 蓝湖前端逆向流水线公共库：chunk 发现/按需下载、Wakaru 解包、差分比较。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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

// 解包目标对应的 chunk 集合
export type ReverseTarget = 'd2c' | 'inspect';

// 各目标需要的 chunk（discoverChunks 名单的 key，前缀匹配兜底懒加载 chunk）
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
    const file = chunks[key] ?? Object.entries(chunks).find(([k]) => k.startsWith(`${key}.`))?.[1];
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
    .filter(([key]) => TARGET_CHUNK_KEYS[target].some((k) => key === k || key.startsWith(`${k}.`)))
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
    console.warn(
      `[wakaru] 解包存在报错（exit=${res.status}），但已产出 ${produced.length} 个模块，继续`,
    );
  }
}

// 从 chunk 表解析 target 需要的文件名：先按 key 精确匹配，再按前缀兜底
function resolveChunkFiles(chunks: Record<string, string>, target: ReverseTarget): string[] {
  return TARGET_CHUNK_KEYS[target].map((key) => {
    const file = chunks[key] ?? Object.entries(chunks).find(([k]) => k.startsWith(`${key}.`))?.[1];
    if (!file) throw new Error(`chunk 名单中未找到 ${key}`);
    return file;
  });
}

/**
 * 确保 d2c 转换器的原始 chunk 就绪：manifest（提供 webpack runtime）+ 模块 chunk。
 * 差分基准直接在原始 chunk 上精准加载，不依赖 Wakaru 解包产物。
 */
export async function ensureConverterChunks(
  force = false,
): Promise<{ manifest: string; chunks: string[] }> {
  const chunks = await ensureChunks('d2c', force);
  const manifest =
    chunks.manifest ?? Object.entries(chunks).find(([k]) => k.startsWith('manifest.'))?.[1];
  if (!manifest) throw new Error('chunk 名单中未找到 manifest');
  const dest = join(BUNDLE_DIR, manifest);
  if (!existsSync(dest)) download(`${CDN_BASE}/${manifest}`, dest);
  return { manifest, chunks: resolveChunkFiles(chunks, 'd2c') };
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
