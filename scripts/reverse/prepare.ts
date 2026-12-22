// 逆向蓝湖前端产物：按 target 下载对应 chunk 并用 Wakaru 解包，供阅读源码。
//
// 用法：
//   bun run scripts/reverse/prepare.ts                    # d2c：转换器模块
//   bun run scripts/reverse/prepare.ts --target inspect   # inspect 标注模块
//   --force  重新下载/解包（蓝湖发版后用）
import { cac } from 'cac';
import { ensureUnpacked, type ReverseTarget } from './lib';

const cli = cac('reverse-prepare');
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

await ensureUnpacked(t as ReverseTarget, force === true);
console.log(`[${t}] 产物就绪: .reverse/wakaru/${t}/`);
