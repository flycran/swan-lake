// 精准加载运行时：执行蓝湖 manifest 里的官方 webpack runtime，直接复用其 require。
// 不手写 webpack 语义，chunk 字节也不做反编译或改写。
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const BUNDLE_DIR = join(ROOT, '.reverse/bundle');

type Factory = (module: unknown, exports: unknown, require: unknown) => void;
type RealRequire = (id: string) => Record<string, unknown>;

const noop = (): void => {};

// 探针：runtime 启动时会执行队列里的入口模块，借此取得内部的 require
const PROBE_CHUNK = 999_999;
const PROBE_MODULE = '__converter_probe__';

/** 转换器签名 */
export type Convert = (doc: unknown, kind: string, options?: unknown) => unknown;

/**
 * 按行为识别转换器导出，不依赖压缩后的导出名（如 `c`）。
 * 判据：接受 (doc, kind) 且产出带 `info` 数组的对象；其他导出即使可调用也不匹配。
 */
export function resolveConverter(
  moduleExports: Record<string, unknown>,
  probe: { doc: unknown; kind: string },
): Convert {
  const candidates = Object.entries(moduleExports).filter(
    ([, value]) => typeof value === 'function',
  );
  for (const [, value] of candidates) {
    try {
      const out = (value as Convert)(probe.doc, probe.kind, undefined);
      if (out && typeof out === 'object' && Array.isArray((out as { info?: unknown }).info)) {
        return value as Convert;
      }
    } catch {
      // 非转换器导出，继续尝试
    }
  }
  throw new Error(
    `模块导出中未找到转换函数（试过 ${candidates.map(([name]) => name).join(', ') || '无函数'}）`,
  );
}

export class PreciseRuntime {
  /** chunk 注册的模块 factory，只用于按特征定位目标模块 */
  private modules = new Map<string, Factory>();
  private requireFn: RealRequire | null = null;
  readonly chunks: string[] = [];

  get moduleCount(): number {
    return this.modules.size;
  }

  /** 加载 manifest 与 chunk；manifest 提供 runtime，必须排在最前 */
  load(manifestFile: string, chunkFiles: string[]): void {
    const shim = this.createWindowShim();
    this.installGlobals(shim);
    this.bootRuntime(shim, manifestFile);

    const queue = shim.webpackJsonp as { push: (args: unknown) => unknown };
    const realPush = queue.push;
    // 截获模块表后转发给官方 push；这里只做登记，模块执行仍由官方 require 负责
    queue.push = (args: unknown) => {
      const [, moduleMap] = args as [number[], Record<string, Factory>];
      for (const [id, factory] of Object.entries(moduleMap)) this.modules.set(id, factory);
      return realPush(args);
    };

    for (const file of chunkFiles) this.evalFile(shim, file);
  }

  require(id: string): Record<string, unknown> {
    if (!this.requireFn) throw new Error('runtime 未初始化');
    return this.requireFn(id);
  }

  /** 按特征定位转换器模块，返回模块 id */
  locateConverter(): string {
    const hits = [...this.modules.entries()].filter(([, factory]) => {
      const src = factory.toString();
      // 双特征带引号：调用方模块（上传入口）只有不带引号的属性访问，故不会误命中
      return src.includes('"d2c-figma"') && src.includes('"sketchPlugin"');
    });
    if (hits.length !== 1) {
      throw new Error(
        `转换器定位到 ${hits.length} 个模块（预期 1 个）: ${hits.map(([id]) => id).join(', ')}`,
      );
    }
    return hits[0]![0];
  }

  /** 模块 factory 源码（观测用） */
  factorySource(id: string): string {
    return this.modules.get(id)?.toString() ?? '';
  }

  /** 执行 manifest，从探针模块取到官方 require */
  private bootRuntime(shim: Record<string, unknown>, manifestFile: string): void {
    (shim.webpackJsonp as unknown[]).push([
      [PROBE_CHUNK],
      {
        [PROBE_MODULE]: (_module: unknown, _exports: unknown, require: unknown) => {
          this.requireFn = require as RealRequire;
        },
      },
      [[PROBE_MODULE]],
    ]);
    this.evalFile(shim, manifestFile);
    if (!this.requireFn) throw new Error('manifest 未产出 webpack require');
  }

  private evalFile(shim: Record<string, unknown>, file: string): void {
    const src = readFileSync(join(BUNDLE_DIR, file), 'utf8');
    this.chunks.push(file);
    // 浏览器全局以形参注入：模块 factory 保留该作用域，require 时仍可访问 shim
    const run = new Function(
      'window',
      'document',
      'self',
      'navigator',
      'location',
      `${src}\n//# sourceURL=${file}`,
    ) as (...args: unknown[]) => void;
    run(shim, shim.document, shim, shim.navigator, shim.location);
  }

  /**
   * 模块内的自由变量只能经 globalThis 解析，故 shim 需挂到全局。
   * 进程一次性使用，不负责还原。
   */
  private installGlobals(shim: Record<string, unknown>): void {
    const values: Record<string, unknown> = {
      window: shim,
      self: shim,
      document: shim.document,
      navigator: shim.navigator,
      location: shim.location,
    };
    for (const [name, value] of Object.entries(values)) {
      Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    }
  }

  private createWindowShim(): Record<string, unknown> {
    const windowShim: Record<string, unknown> = {
      webpackJsonp: [] as unknown[],
      addEventListener: noop,
      removeEventListener: noop,
      navigator: { userAgent: '' },
      location: { href: '', protocol: 'https:', host: '' },
      document: {},
    };
    windowShim.document = {
      createElement: () => ({
        setAttribute: noop,
        appendChild: noop,
        style: {},
        getContext: () => null,
      }),
      head: { appendChild: noop },
      body: { appendChild: noop },
      querySelector: () => null,
      addEventListener: noop,
      createTextNode: () => ({}),
    };
    return windowShim;
  }
}
