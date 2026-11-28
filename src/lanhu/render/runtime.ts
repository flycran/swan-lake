/**
 * 执行层：在 node:vm 隔离上下文中挂载虚拟 DOM 并执行用户 JS。
 *
 * 上下文只注入 document、root 与受控 console（每次调用按方法名收集），
 * 不暴露 process/require/fetch 等宿主能力；同步死循环由 vm timeout 兜底，
 * 超时与运行异常以字符串形式进 error，不向调用方抛出。
 */
import vm from 'node:vm';
import type { LanhuElement } from './vdom';

export type ConsoleMethod = 'log' | 'info' | 'warn' | 'error' | 'debug' | 'table';

export interface ConsoleCall {
  method: ConsoleMethod;
  args: unknown[];
}

export interface RunOptions {
  /** 同步执行超时毫秒数；默认 200 */
  timeout?: number;
}

export interface RunResult {
  /** 收集到的 console 调用，按执行顺序 */
  calls: ConsoleCall[];
  /** 执行异常的 "name: message"；正常结束为 undefined */
  error?: string;
}

export function runScript(root: LanhuElement, code: string, options: RunOptions = {}): RunResult {
  const calls: ConsoleCall[] = [];
  const record =
    (method: ConsoleMethod) =>
    (...args: unknown[]) => {
      calls.push({ method, args });
    };
  const document = root.ownerDocument as Document & { artboardElement?: LanhuElement };
  // 每个画板有独立 document，该入口只在本画板文档上生效，无需清理
  Object.defineProperty(document, 'artboardElement', {
    get: () => root,
    configurable: true,
  });
  const sandbox = {
    document,
    root,
    console: {
      log: record('log'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
      debug: record('debug'),
      table: record('table'),
    },
  };
  try {
    const context = vm.createContext(sandbox);
    // 严格模式：隐式全局与对冻结模型的写入都会抛错，而不是静默失败
    vm.runInContext(`'use strict';\n${code}`, context, {
      timeout: options.timeout ?? 200,
      filename: 'lanhu-runtime.js',
    });
    return { calls };
  } catch (e) {
    return { calls, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
  }
}
