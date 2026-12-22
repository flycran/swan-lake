import { defineConfig, type Plugin } from 'vitest/config';

/** 让 *.md 在 vitest(vite) 中以纯文本导入，对齐 bun 的 `with { type: 'text' }` 行为 */
function mdText(): Plugin {
  return {
    name: 'swan-lake:md-text',
    enforce: 'pre',
    transform(code, id) {
      const [path] = id.split('?');
      if (!path?.endsWith('.md')) return null;
      return `export default ${JSON.stringify(code)}`;
    },
  };
}

export default defineConfig({
  test: {
    pool: 'threads',
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts', 'scripts/**/*.test.ts'],
    typecheck: {
      enabled: true,
      include: ['src/**/*.test-d.ts'],
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      // 生成代码和本地预览不计入覆盖率。
      exclude: ['src/api/**', 'src/**/preview/**'],
      reportsDirectory: './coverage',
      thresholds: {
        statements: 80,
        branches: 65,
        functions: 85,
        lines: 84,
      },
    },
  },
  plugins: [mdText()],
});
