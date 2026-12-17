import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseHTML } from 'linkedom';
import { compile } from 'tailwindcss';

const require = createRequire(import.meta.url);
const tailwindCssPath = require.resolve('tailwindcss/index.css');
const tailwindCss = readFile(tailwindCssPath, 'utf8');

function collectClasses(html: string): string[] {
  const { document } = parseHTML(html);
  const classes = new Set<string>();

  for (const element of document.querySelectorAll('[class]')) {
    const value = element.getAttribute('class');
    if (!value) continue;
    for (const className of value.split(/\s+/)) {
      if (className) classes.add(className);
    }
  }

  return [...classes];
}

export async function compileTailwindCss(html: string): Promise<string> {
  const compiler = await compile(await tailwindCss, {
    base: path.dirname(tailwindCssPath),
  });
  return compiler.build(collectClasses(html));
}
