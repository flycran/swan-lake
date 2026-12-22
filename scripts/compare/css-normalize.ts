/**
 * 用 Biome 的 CSS formatter 归一化单条样式声明，消除官方面板与引擎之间
 * 纯格式差异（函数内空白、十六进制大小写、逗号后空白等）。
 *
 * 逐条格式化而不是整块：对比按声明为单位、忽略行序，整块格式化后还要再拆分，
 * 长值折行会让拆分变得不可靠。解析失败直接抛错，不做降级比较。
 *
 * 版本约束：此处的 wasm formatter 与 `@biomejs/biome` 固定为同一版本，
 * 避免两套 formatter 行为不一致；升级时两者须同步。
 */
import { Biome } from '@biomejs/js-api/nodejs';

/** 只依赖 formatter 的语义输出，行宽在折叠空白后不影响结果 */
const FORMAT_CONFIG = {
  formatter: { enabled: true, lineWidth: 320, indentStyle: 'space', indentWidth: 2 },
} as const;

const WRAPPER = '.design-compare';

/**
 * 创建声明归一化函数：输入一条声明（可带分号），输出格式化后的同一条声明。
 * Biome 实例与项目只初始化一次，供整轮对比复用。
 */
export function createCssDeclarationFormatter(): (declaration: string) => string {
  const biome = new Biome();
  const { projectKey } = biome.openProject();
  biome.applyConfiguration(projectKey, FORMAT_CONFIG);
  return (declaration) => {
    const { content, diagnostics } = biome.formatContent(
      projectKey,
      `${WRAPPER} {\n${declaration}\n}`,
      { filePath: 'design-compare.css' },
    );
    if (diagnostics.length > 0) {
      const detail = diagnostics.map((diagnostic) => diagnostic.description).join('; ');
      throw new Error(`CSS 声明格式化失败：${detail}；declaration=${JSON.stringify(declaration)}`);
    }
    const open = content.indexOf('{');
    const close = content.lastIndexOf('}');
    if (open < 0 || close <= open) {
      throw new Error(`CSS 声明格式化输出异常；declaration=${JSON.stringify(declaration)}`);
    }
    // 只移除 formatter 包裹规则留下的边界空白；值内空白保留给语义比较
    return content.slice(open + 1, close).trim();
  };
}
