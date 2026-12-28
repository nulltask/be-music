import { resolve } from 'node:path';
import { describe, expect, test } from 'vite-plus/test';
import { basecoatSubset } from './basecoat-subset.ts';

// Basecoat resolves from a package that depends on it.
const packageDir = resolve(import.meta.dirname, '../../packages/service-web-theme');

describe('basecoatSubset', () => {
  test("imports the base and the listed components' structure in Basecoat's order", () => {
    const css = basecoatSubset(packageDir, ['tooltip', 'button', 'collapsible']);
    const imports = css.match(/^@import '[^']+';$/gm);
    expect(imports).toEqual([
      "@import 'basecoat-css/base/base.css';",
      "@import 'basecoat-css/components/button.css';",
      "@import 'basecoat-css/components/collapsible.css';",
      "@import 'basecoat-css/components/tooltip.css';",
    ]);
  });

  test("keeps only the listed components' style sections, in the style file's order", () => {
    const css = basecoatSubset(packageDir, ['field', 'input']);
    const headings = [...css.matchAll(/^ {2}\/\* ([\w ]+) \*\/$/gm)].map((match) => match[1]);
    // vega.css styles Input before Field, whatever order the list gives.
    expect(headings).toEqual(['Input', 'Field']);
    expect(css).toContain('.input');
    expect(css).not.toContain('.btn');
    expect(css).not.toContain('.sidebar');
  });
});
