/**
 * 执行层：在 node:vm 隔离上下文中挂载虚拟 DOM 并执行用户 JS。
 *
 * 上下文只注入 document、root 与受控 console；console 输出实时进入 ToolResult。
 * 不暴露 process/require/fetch 等宿主能力；同步死循环由 vm timeout 兜底，
 * 运行异常通过 ToolResult.notice 返回。
 */
import vm from 'node:vm';
import { ToolResult } from '../../tool-result';
import type { ConsoleMethod } from '../../utils/formatConsole';
import { formatConsoleCall } from '../../utils/formatConsole';
import { cropDesignRect } from '../asset/crop';
import type { DownloadedAsset, SourceScaleHint } from '../asset/download';
import { downloadDesignImage } from '../asset/download';
import { type LanhuDocument, type LanhuElement, LanhuElementView } from './vdom';

export async function runScript(
  root: LanhuElement,
  code: string,
  imageUrl?: string,
  sourceScaleHint: SourceScaleHint = {},
): Promise<void> {
  const rootInfo = root.info;
  let basePromise: Promise<DownloadedAsset> | null = null;

  const getBase = async (): Promise<DownloadedAsset> => {
    if (!imageUrl) throw new Error('设计画板版本缺少底图 URL');
    // 运行时的底图只用于看图和定位，固定 1x，保证目测像素与画板坐标一一对应
    basePromise ??= downloadDesignImage(imageUrl, sourceScaleHint, 1);
    return basePromise;
  };

  const crop = async (element: LanhuElementView): Promise<void> => {
    const info = element.info;
    if (!info?.width || !info.height) {
      ToolResult.notice('view 图层缺少有效尺寸，无法截取');
      return;
    }

    try {
      const base = await getBase();
      const cropped = await cropDesignRect(
        Buffer.from(base.data),
        rootInfo!,
        { x: info.left ?? 0, y: info.top ?? 0, width: info.width, height: info.height },
        info.id ?? 'console-crop',
      );
      ToolResult.image(cropped.data, cropped.mimeType);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      ToolResult.notice(`截取失败：${reason}`);
    }
  };

  const emit =
    (method: ConsoleMethod) =>
    (...args: unknown[]) => {
      for (const block of formatConsoleCall({ method, args })) {
        if (block.type === 'code') ToolResult.code(block.text, block.lang);
        else ToolResult.text(block.text);
      }
    };

  const document = root.ownerDocument as LanhuDocument;
  const sandbox = {
    document,
    root,
    console: {
      log: emit('log'),
      info: emit('info'),
      warn: emit('warn'),
      error: emit('error'),
      debug: emit('debug'),
      table: emit('table'),
      crop: async (element: LanhuElementView) => {
        await crop(element);
      },
    },
  };

  const context = vm.createContext(sandbox);
  // vm.Script 不支持顶层 await（只有模块可以），因此包成 async 函数体执行；
  // 外层 await 保证 reject（包括 await 之后的异常）会作为工具异常返回，
  // 也保证异步 console 输出在工具返回前写完。严格模式下隐式全局与对冻结模型的写入都会抛错。
  const script = `(async () => {\n'use strict';\n${code}\n})()`;
  await (vm.runInContext(script, context, {
    timeout: 2 * 60 * 1000,
    filename: 'lanhu-runtime.js',
  }) as Promise<void>);
}
