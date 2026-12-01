/**
 * 工具返回的统一装配管线（注入式）。注册处原样使用 server.registerTool，仅处理器就地包 wrap：
 * `server.registerTool(name, cfg, wrap(async (args) => { image(x); return '...' }))`。
 * handler 内可经 text()/json()/image() 注入结果块，按调用顺序呈现；
 * 返回值自动变为一次文本/JSON 注入（undefined 不注入）。
 * 工具入参 text_offset 由管线统一消费：对所有文本注入（含返回值）生效并自动上报截断提示。
 * notice() 收集的警告与版本更新等全局提示拼成一个 Markdown 块，在主体执行结束后注入，无内容则不注入。
 * 阻断性失败以抛 ToolFailure 表达；块结构、提示区块、isError 等呈现规则只存在于本模块。
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { CallToolResult, ContentBlock, ImageContent } from '@modelcontextprotocol/server';
import packageJson from '../package.json';
import type { Envelope } from './api';
import { getNewerVersion, kickUpdateCheck } from './update-check';
import { isBusinessSuccess, isFailureResult } from './utils/request-result-helpers';

/** 工具异常 */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}

/** 把 api 层的传输/业务失败塌缩为抛出，成功时直接返回封套载荷 */
export function unwrap<T extends Envelope = Envelope>(
  res: (
    | {
        data: undefined;
        error: unknown;
      }
    | {
        data: T;
        error: undefined;
      }
  ) & {
    request?: Request;
    response?: Response;
  },
) {
  if (isFailureResult(res)) {
    throw new ToolError(`接口请求失败：${String(res.error)}`);
  }
  if (!isBusinessSuccess(res)) {
    throw new ToolError(res.data.msg ?? '接口返回业务失败');
  }
  return res.data.data;
}

interface ToolStore {
  blocks: ContentBlock[];
  notices: string[];
  /** 由 wrap 从工具入参 text_offset 读入，对所有文本注入（含返回值）统一生效 */
  offset: number;
}

const toolStore = new AsyncLocalStorage<ToolStore>();

/** 文本注入；offset 越界由 slice 天然钳位，截断情况自动上报提示 */
function pushText(store: ToolStore, content: string): void {
  const sliced = store.offset > 0 ? content.slice(store.offset) : content;
  if (sliced.length !== content.length) {
    store.notices.push(`正文已截断：共 ${content.length} 字符，本次返回末尾 ${sliced.length} 字符`);
  }
  if (sliced) store.blocks.push({ type: 'text', text: sliced });
}

/** 注入文本块 */
export function text(content: string): void {
  const store = toolStore.getStore();
  if (store) pushText(store, content);
}

/** 注入 JSON 块 */
export function json(value: unknown): void {
  const store = toolStore.getStore();
  if (store) pushText(store, JSON.stringify(value));
}

/** 注入图片块 */
export function image(block: ImageContent): void {
  toolStore.getStore()?.blocks.push(block);
}

/**
 * 添加提示
 */
export function notice(content: string): void {
  toolStore.getStore()?.notices.push(content);
}

/** 警告与更新拼成一个 `## 提示` Markdown 块；无内容返回空数组 */
function noticeBlockIfAny(notices: string[]): ContentBlock[] {
  if (notices.length === 0) return [];
  return [{ type: 'text', text: ['## 提示', ...notices.map((n) => `- ${n}`)].join('\n') }];
}

function toFailureMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 管线高阶函数：把 handler 包装成 SDK 兼容的 handler。
 * 唤起版本检测 → 建立注入上下文 → 调 handler → 返回值自动注入 → 末尾拼提示块（含更新提醒）。
 * SDK 真实的 ctx 参数原样传给 handler，不做重解释。
 */
export function wrap<Args, Ctx>(
  handler: (args: Args, ctx: Ctx) => unknown,
): (args: Args, ctx: Ctx) => Promise<CallToolResult> {
  return async (args, ctx) => {
    kickUpdateCheck();
    // text_offset 是管线约定的通用入参，工具入参类型不感知它
    const offset = (args as { text_offset?: number } | undefined)?.text_offset ?? 0;
    const store: ToolStore = { blocks: [], notices: [], offset };
    try {
      const returned = await toolStore.run(store, () => handler(args, ctx));
      // 返回值注入与普通注入同规则（含 offset 截断），故先注入再取 notices
      if (typeof returned === 'string') pushText(store, returned);
      else if (returned !== undefined) pushText(store, JSON.stringify(returned));
      const notices = [...store.notices];
      const newer = getNewerVersion();
      if (newer) {
        notices.push(
          `发现新版本 [${newer}](https://github.com/flycran/swan-lake/releases/tag/v${newer})（当前 ${packageJson.version}），建议及时更新获得修复和最新功能。`,
        );
      }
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
