// 差分一致性测试的专用配置：主配置（vitest.config.ts）不含该测试文件，
// 因此 CI 与 `bun run test` 永不加载它；仅本地 RUN_GOLDEN=1 手动运行。
// root 显式指回项目根，避免缓存目录落在本子目录。
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('../..', import.meta.url)),
  test: {
    include: ['scripts/reverse/golden.test.ts'],
  },
});
