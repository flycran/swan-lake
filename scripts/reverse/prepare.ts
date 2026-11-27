// 逆向蓝湖前端产物：按 target 下载对应 chunk 并用 Wakaru 解包。
//
// 用法：
//   bun run reverse:prepare                    # d2c（默认）：转换器产物，diff 也会自动就绪
//   bun run reverse:prepare --target inspect   # inspect 标注模块：解包产物供人工分析
//   --force  重新下载/解包（蓝湖发版后用）
import { cac } from 'cac';
import { ensureBlackbox, ensureUnpacked, type ReverseTarget } from './lib';

const cli = cac('reverse:prepare');
cli
  .option('--target <t>', '逆向目标：d2c（默认）| inspect')
  .option('--force', '重新下载/解包（蓝湖发版后用）')
  .help();
// cac 输出 help 后不会自动退出，直接执行的脚本需自行终止
const { help, target, force } = cli.parse().options;
if (help) process.exit(0);

const t = (target as string | undefined) ?? 'd2c';
if (t !== 'd2c' && t !== 'inspect') {
  console.error(`未知 --target ${t}（可选 d2c | inspect）`);
  process.exit(1);
}

if (t === 'inspect') {
  await ensureUnpacked('inspect', force === true);
  console.log('[inspect] 产物就绪: .reverse/wakaru/inspect/（人工分析用）');
} else {
  const converter = await ensureBlackbox(force === true);
  console.log(`[d2c] 转换器模块: ${converter}`);
  console.log('[d2c] 入口 c(doc, kind, options)，经 plugin 兼容层加载');
}
