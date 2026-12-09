/**
 * 工具返回的统一装配管线。
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { CallToolResult, ContentBlock, ImageContent } from '@modelcontextprotocol/server';
import { v4 } from 'uuid';
import packageJson from '../package.json';
import { getNewerVersion, kickUpdateCheck } from './update-check';
import {
  type AppMimeType,
  type BinaryAsset,
  extractExt,
  TEMP_NAMESPACE,
  toBuffer,
  writeTempAsset,
} from './utils/assetOutput';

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
 * 写入临时文件并注入路径；label 用于多文件场景，输出为 "label: 路径"
 *
 * @deprecated
 */
async function fileOld(name: string, asset: BinaryAsset, label?: string): Promise<string> {
  const filePath = await writeTempAsset(name, asset);
  const store = toolStore.getStore()!;
  pushText(label ? `${label}: ${filePath}` : filePath);
  return filePath;
}

/**
 * 注入图片块
 *
 * @deprecated
 */
function imageOld(block: ImageContent): void {
  toolStore.getStore()?.blocks.push(block);
}

export interface ImageAsset {
  data: ArrayBuffer;
  /** MIME 类型，由字节内容推导 */
  mimeType: AppMimeType;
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

/**
 * 本地缓存文件
 *
 * 默认不会自动插入上下文，返回文件路径
 */
async function file(data: ArrayBuffer | Uint8Array, mimeType: AppMimeType, insert: boolean) {
  const dir = path.join(tmpdir(), TEMP_NAMESPACE, 'file');
  await mkdir(dir, { recursive: true });
  const filePath = path.join(dir, `${v4()}.${extractExt(mimeType)}`);
  await writeFile(filePath, toBuffer(data));

  if (insert) {
    pushText(`插入一个文件: ${filePath}`);
  }

  return filePath;
}

/**
 * 添加提示
 */
function notice(content: string): void {
  toolStore.getStore()?.notices.push(content);
}

/** 向工具结果添加内容 */
export const ToolResult = {
  fileOld: fileOld,
  file,
  imageOld: imageOld,
  image,
  resource,
  json,
  text,
  notice,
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
    // text_offset 是管线约定的通用入参，工具入参类型不感知它
    const offset = (args as { text_offset?: number } | undefined)?.text_offset;
    const store: ToolStore = { blocks: [], notices: [], resources: [], offset };
    try {
      const returned = await toolStore.run(store, () => handler(args, ctx));
      // 返回值注入与普通注入同规则（含 offset 截断），故先注入再取 notices
      if (typeof returned === 'string') pushText(returned, store);
      else if (returned !== undefined) pushText(JSON.stringify(returned), store);

      const notices = [...store.notices];
      const newer = getNewerVersion();
      if (newer) {
        notices.push(
          `发现新版本 [${newer}](https://github.com/flycran/swan-lake/releases/tag/v${newer})（当前 ${packageJson.version}），建议及时更新获得修复和最新功能。`,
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
