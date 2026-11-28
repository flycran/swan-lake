/**
 * 执行层：在 node:vm 隔离上下文中挂载虚拟 DOM 并执行用户 JS。
 *
 * 上下文只注入 document、root 与受控 console（各级别输出统一收集进 logs），
 * 不暴露 process/require/fetch 等宿主能力；同步死循环由 vm timeout 兜底，
 * 超时与运行异常以字符串形式进 error，不向调用方抛出。
 */
import vm from 'node:vm';
import type { LanhuElement } from './vdom';

export interface RunOptions {
  /** 同步执行超时毫秒数；默认 200 */
  timeout?: number;
}

export interface RunResult {
  /** 收集到的 console 输出，每次调用一项 */
  logs: unknown[][];
  /** 执行异常的 "name: message"；正常结束为 undefined */
  error?: string;
}

export function runScript(root: LanhuElement, code: string, options: RunOptions = {}): RunResult {
  const logs: unknown[][] = [];
  const push = (...args: unknown[]) => {
    logs.push(args);
  };
  const sandbox = {
    document: root.ownerDocument,
    root,
    console: { log: push, info: push, warn: push, error: push, debug: push },
  };
  try {
    const context = vm.createContext(sandbox);
    // 严格模式：隐式全局与对冻结模型的写入都会抛错，而不是静默失败
    vm.runInContext(`'use strict';\n${code}`, context, {
      timeout: options.timeout ?? 200,
      filename: 'lanhu-runtime.js',
    });
    return { logs };
  } catch (e) {
    return { logs, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
  }
}
