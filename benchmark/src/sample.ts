/**
 * 样本解析：模板仓库 clone 到本地，参考图由蓝湖链接下载后固化。
 *
 * 参考图只用于评分，不进入 agent 工作区。有 MCP 的方案通过各自的工具取设计信息，
 * 无 MCP 的方案使用复制进项目目录的设计图。
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import sharp from 'sharp';
import { listProjectImages } from '../../src/api';
import { downloadDesignImage } from '../../src/lanhu/asset/download';
import { loadDesignTree } from '../../src/lanhu/design/load';
import { isBusinessSuccess, isFailureResult } from '../../src/utils/request-result-helpers';
import type { PageDefinition, SampleDefinition } from './types';

const BENCH_ROOT = resolve(new URL('..', import.meta.url).pathname);

async function clone(repo: string, ref: string | undefined, dest: string): Promise<void> {
  if (existsSync(dest)) return;
  await mkdir(dirname(dest), { recursive: true });

  const args = ['clone', '--depth', '1'];
  if (ref !== undefined) args.push('--branch', ref);
  args.push(repo, dest);

  const proc = Bun.spawn(['git', ...args], { stdout: 'ignore', stderr: 'pipe' });
  const code = await proc.exited;
  if (code !== 0) {
    const message = await new Response(proc.stderr).text();
    throw new Error(`git clone 失败（${repo}）：${message.trim()}`);
  }
}

/** 项目链接的 query 在 hash 路由里，普通 query 作为兜底 */
function parseProjectUrl(design: string): string {
  const url = new URL(design);
  const hash = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
  const queryIndex = hash.indexOf('?');
  const query = queryIndex >= 0 ? hash.slice(queryIndex + 1) : url.search.slice(1);
  const params = new URLSearchParams(query);

  const projectId = params.get('pid') ?? params.get('project_id');
  if (projectId === null) throw new Error(`项目链接缺少 pid：${design}`);
  return projectId;
}

export async function loadSample(path: string): Promise<SampleDefinition> {
  const raw = JSON.parse(await readFile(path, 'utf8')) as unknown;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('样本配置必须是单个对象');
  }

  const sample = raw as SampleDefinition;
  if (typeof sample.id !== 'string' || sample.id === '') throw new Error('样本缺少 id');
  if (typeof sample.design !== 'string' || sample.design === '') {
    throw new Error('样本缺少 design');
  }
  if (sample.prompt !== undefined && sample.promptFile !== undefined) {
    throw new Error('样本的 prompt 与 promptFile 只能提供一个');
  }
  if (sample.prompt === undefined && sample.promptFile === undefined) {
    throw new Error('样本缺少 prompt 或 promptFile');
  }
  return sample;
}

export async function resolveTemplate(
  sample: SampleDefinition,
  cacheRoot: string,
): Promise<string | null> {
  if (sample.template === undefined) return null;

  // 本地路径直接使用；远程仓库按 ref 固定
  if (!/^(https?:|git@)/.test(sample.template)) {
    const local = isAbsolute(sample.template)
      ? sample.template
      : resolve(BENCH_ROOT, sample.template);
    if (!existsSync(local)) throw new Error(`模板目录不存在：${local}`);
    return local;
  }

  const dest = join(cacheRoot, 'templates', sample.id);
  await clone(sample.template, sample.templateRef, dest);
  return dest;
}

/** 列出项目下的画板；样本指定画板名称时只保留匹配项 */
export async function discoverPages(sample: SampleDefinition): Promise<PageDefinition[]> {
  const projectId = parseProjectUrl(sample.design);
  const response = await listProjectImages({ query: { project_id: projectId } });
  if (isFailureResult(response)) throw new Error(`列出页面失败：${String(response.error)}`);
  if (!isBusinessSuccess(response)) throw new Error(response.data.msg || '列出页面失败');

  const all = response.data.data.images.map((image) => ({
    id: image.id,
    name: image.name,
    imageId: image.id,
  }));

  if (sample.pages === undefined || sample.pages.length === 0) return all;

  const wanted = new Set(sample.pages);
  const matched = all.filter((page) => wanted.has(page.name));
  const missing = sample.pages.filter((name) => !matched.some((page) => page.name === name));
  if (missing.length > 0) throw new Error(`未找到画板：${missing.join('、')}`);
  return matched;
}

export interface ReferenceImage {
  path: string;
  width: number;
  height: number;
}

/**
 * 下载画板原光栅并缩放到画板逻辑尺寸。
 *
 * 尺寸取自设计树根节点，不能使用画板信息里的 width/height：
 * 后者是缩略图尺寸，与逻辑画布不一致。
 */
export async function fetchReference(
  sample: SampleDefinition,
  page: PageDefinition,
  cacheRoot: string,
): Promise<ReferenceImage> {
  const cachePath = join(cacheRoot, 'references', `${page.id}.png`);
  const projectId = parseProjectUrl(sample.design);

  const { version, tree } = await loadDesignTree(projectId, page.imageId);
  const width = tree.width ?? 0;
  const height = tree.height ?? 0;
  if (width <= 0 || height <= 0) throw new Error('设计树根节点缺少有效尺寸');
  if (!version.url) throw new Error('画板缺少引用光栅');

  if (!existsSync(cachePath)) {
    const image = await downloadDesignImage(version.url);
    const reference = await sharp(Buffer.from(image.data))
      .resize(width, height, { fit: 'fill' })
      .png()
      .toBuffer();
    await mkdir(dirname(cachePath), { recursive: true });
    await writeFile(cachePath, reference);
  }

  return { path: cachePath, width, height };
}
