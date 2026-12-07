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
import type { DownloadedAsset } from '../asset/download';
import { downloadDesignImage } from '../asset/download';
import { type LanhuDocument, type LanhuElement, LanhuElementView } from './vdom';

export async function runScript(
  root: LanhuElement,
  code: string,
  imageUrl?: string,
): Promise<void> {
  const rootInfo = root.info;
  const pendingCrops: Promise<void>[] = [];
  let basePromise: Promise<DownloadedAsset> | null = null;

  const getBase = async (): Promise<DownloadedAsset> => {
    if (!imageUrl) throw new Error('设计画板版本缺少底图 URL');
    basePromise ??= downloadDesignImage(imageUrl);
    return basePromise;
  };

  const crop = async (element: LanhuElementView): Promise<void> => {
    const info = element.info;
    if (!info?.width || !info.height) {
      ToolResult.notice('view 图层缺少有效尺寸，无法截取');
      return;
    }

    const x = info.left ?? 0;
    const y = info.top ?? 0;
    try {
      const base = await getBase();
      const cropped = await cropDesignRect(
        Buffer.from(base.data),
        rootInfo!,
        { x, y, width: info.width, height: info.height },
        info.id ?? 'console-crop',
      );
      ToolResult.text(
        `\`console.crop(lid=${info.id ?? '(无 id)'}, 绝对坐标=(${x}, ${y}), 大小=${info.width}x${info.height})\``,
      );
      ToolResult.image({
        type: 'image' as const,
        data: Buffer.from(cropped.data).toString('base64'),
        mimeType: cropped.mimeType,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      ToolResult.notice(`截取失败：${reason}`);
    }
  };

  const emit =
    (method: ConsoleMethod) =>
    (...args: unknown[]) => {
      ToolResult.text(formatConsoleCall({ method, args }));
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
      crop: (element: LanhuElementView) => {
        const task = crop(element);
        pendingCrops.push(task);
        return task;
      },
    },
  };

  const context = vm.createContext(sandbox);
  try {
    // 严格模式：隐式全局与对冻结模型的写入都会抛错，而不是静默失败
    vm.runInContext(`'use strict';\n${code}`, context, {
      timeout: 2 * 60 * 1000,
      filename: 'lanhu-runtime.js',
    });
  } catch (error) {
    const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    ToolResult.notice(`执行错误：${reason}`);
  }
  // 等所有截图完成；用户即使没写 await，也能拿到图片
  await Promise.all(pendingCrops);
}
