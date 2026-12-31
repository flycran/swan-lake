/**
 * 工具返回的统一装配管线。
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { CallToolResult, ContentBlock } from '@modelcontextprotocol/server';
import { v4 } from 'uuid';
import packageJson from '../package.json';
import { getNewerVersion, kickUpdateCheck, releaseUrl } from './update-check';
import { type AppMimeType, extractExt, TEMP_NAMESPACE, toBuffer } from './utils/assetOutput';
import { runWithoutCacheRead } from './utils/cache';

/** 工具异常 */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}

interface ToolStore {
  blocks: ContentBlock[];
  notices: string[];
  resources: ContentBlock[];
  offset?: number;
}

const toolStore = new AsyncLocalStorage<ToolStore>();

/** 文本注入 */
function pushText(content: string, store?: ToolStore): void {
  if (!store) store = toolStore.getStore()!;
  const sliced = store.offset ? content.slice(store.offset) : content;
  if (sliced.length !== content.length) {
    store.notices.push(`正文已截断：共 ${content.length} 字符，本次返回末尾 ${sliced.length} 字符`);
  }
  if (sliced) store.blocks.push({ type: 'text', text: sliced });
}

/** 注入文本块 */
function text(content: string): void {
  const store = toolStore.getStore();
  if (store) pushText(content);
}

/** 注入 JSON 块 */
function json(value: unknown): void {
  const store = toolStore.getStore();
  if (store) pushText(JSON.stringify(value));
}

/**
 * 添加图片
 */
function image(data: ArrayBuffer | Uint8Array, mimeType: AppMimeType) {
  const store = toolStore.getStore();
  store?.blocks.push({
    type: 'image',
    data: toBuffer(data).toString('base64'),
    mimeType: mimeType,
  });
}

/**
 * 添加资源
 *
 * 返回 URI
 */
function resource(data: ArrayBuffer | Uint8Array, mimeType: AppMimeType) {
  const store = toolStore.getStore()!;
  const uri = `swan-lake://resource/${v4()}`;
  store.resources.push({
    type: 'resource',
    resource: {
      mimeType,
      uri,
      blob: toBuffer(data).toString('base64'),
    },
  });
  return uri;
}

/** stdio 模式的文件输出目录 */
const LOCAL_FILE_DIR = path.join(tmpdir(), TEMP_NAMESPACE, 'file');

/** HTTP 模式的文件目录，通过 /files/* 提供下载 */
export const HTTP_FILE_DIR = path.join(tmpdir(), TEMP_NAMESPACE, 'http-file');

let httpBaseUrl: string | undefined;

/** HTTP 模式的文件 URL 基准地址；undefined 表示 stdio 本地文件模式 */
export function getHttpBaseUrl(): string | undefined {
  return httpBaseUrl;
}

/**
 * 启用 HTTP 文件输出：文件写入 HTTP 文件目录，返回 `<base>/files/<name>`。
 *
 * 未配置 `publicUrl` 时 base 为占位符 `<server-url>`，由客户端自行拼出完整地址。
 */
export function enableHttpFileOutput(publicUrl?: string): void {
  const base = publicUrl?.trim().replace(/\/+$/, '');
  httpBaseUrl = base || '<server-url>';
}

/** 关闭 HTTP 文件输出，恢复为 stdio 本地文件模式 */
export function disableHttpFileOutput(): void {
  httpBaseUrl = undefined;
}

/** 当前是否以 HTTP 模式运行 */
export function isHttpMode(): boolean {
  return httpBaseUrl !== undefined;
}

/** 写出文件并返回给 Agent 的定位：stdio 是绝对路径，HTTP 模式是下载 URL */
async function writeOutputFile(
  data: ArrayBuffer | Uint8Array,
  mimeType: AppMimeType,
): Promise<string> {
  const http = isHttpMode();
  const dir = http ? HTTP_FILE_DIR : LOCAL_FILE_DIR;
  await mkdir(dir, { recursive: true });
  const name = `${v4()}.${extractExt(mimeType)}`;
  const filePath = path.join(dir, name);
  await writeFile(filePath, toBuffer(data));
  return http ? `${httpBaseUrl}/files/${name}` : filePath;
}

/**
 * 输出文件
 *
 * 返回给 Agent 的文件定位：stdio 模式是本地绝对路径，HTTP 模式是下载 URL
 */
async function file(
  data: ArrayBuffer | Uint8Array,
  mimeType: AppMimeType,
  insert = false,
): Promise<string> {
  const location = await writeOutputFile(data, mimeType);

  if (insert) {
    pushText(`已生成文件: ${location}`);
  }

  return location;
}

/** 生成 Markdown 代码块文本 */
export function codeBlock(content: string, lang: string): string {
  return '```' + lang + '\n' + content + '\n```';
}

/**
 * 添加代码块
 */
function code(content: string, lang: string) {
  pushText(codeBlock(content, lang));
}

/**
 * 添加提示
 */
function notice(content: string): void {
  toolStore.getStore()?.notices.push(content);
}

/** 向工具结果添加内容 */
export const ToolResult = {
  file,
  image,
  resource,
  json,
  text,
  notice,
  code,
};

function noticeBlockIfAny(notices: string[]): ContentBlock[] {
  if (notices.length === 0) return [];
  return [{ type: 'text', text: ['## 提示', ...notices.map((n) => `- ${n}`)].join('\n') }];
}

function toFailureMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 工具 handler 的包装器
 *
 * 自动处理工具结果
 */
export function toolWrap<Args, Ctx>(
  handler: (args: Args, ctx: Ctx) => unknown,
): (args: Args, ctx: Ctx) => Promise<CallToolResult> {
  return async (args, ctx) => {
    kickUpdateCheck();
    // text_offset / no_cache 是管线约定的通用入参，工具入参类型不感知它们
    const { text_offset: offset, no_cache: noCache } =
      (args as { text_offset?: number; no_cache?: boolean } | undefined) ?? {};
    const store: ToolStore = { blocks: [], notices: [], resources: [], offset };
    try {
      const returned = await toolStore.run(store, () =>
        noCache === true ? runWithoutCacheRead(() => handler(args, ctx)) : handler(args, ctx),
      );
      // 返回值注入与普通注入同规则（含 offset 截断），故先注入再取 notices
      if (typeof returned === 'string') pushText(returned, store);
      else if (returned !== undefined) pushText(JSON.stringify(returned), store);

      const notices = [...store.notices];
      const newer = getNewerVersion();
      if (newer) {
        notices.push(
          `发现新版本 [${newer}](${releaseUrl(newer)})（当前 ${packageJson.version}），建议及时更新获得修复和最新功能。`,
        );
      }
      store.blocks.push(...store.resources);
      store.blocks.push(...noticeBlockIfAny(notices));
      if (store.blocks.length === 0) store.blocks.push({ type: 'text', text: '(无内容)' });
      return { content: store.blocks };
    } catch (error) {
      return {
        content: [{ type: 'text', text: `# 工具执行异常\n\n${toFailureMessage(error)}` }],
        isError: true,
      };
    }
  };
}
