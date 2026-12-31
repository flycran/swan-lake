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
    // 版本检测会真实请求 npm registry，单测里关掉，避免结果取决于外部版本发布时间
    env: { SWAN_LAKE_DISABLE_UPDATE_CHECK: '1' },
    pool: 'threads',
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts', 'scripts/**/*.test.ts'],
    typecheck: {
      enabled: true,
      include: ['src/**/*.test-d.ts'],
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      // 生成代码、本地预览和对标蓝湖官方行为的模块不纳入单元覆盖率。
      exclude: [
        '**/*.md',
        'src/api/**',
        'src/**/preview/**',
        'src/lanhu/design/convert.ts',
        'src/lanhu/render/style.ts',
      ],
      reportsDirectory: './coverage',
      thresholds: {
        statements: 85,
        branches: 70,
        functions: 90,
        lines: 88,
      },
    },
  },
  plugins: [mdText()],
});
