import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vite-plus/test';
import { basecoatSubset, type BasecoatComponent } from './basecoat-subset.ts';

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

  test('knows every Basecoat component but Calendar, in its import order', () => {
    const require = createRequire(join(packageDir, 'package.json'));
    const all = readFileSync(require.resolve('basecoat-css/components'), 'utf8');
    const names = [...all.matchAll(/components\/([\w-]+)\.css/g)].map((match) => match[1]);
    const known = names.filter((name) => name !== 'calendar');
    expect(names).toContain('calendar');
    const css = basecoatSubset(packageDir, [...known].reverse() as BasecoatComponent[]);
    expect([...css.matchAll(/components\/([\w-]+)\.css/g)].map((match) => match[1])).toEqual(known);
    expect(css).not.toContain('shared/calendar.css');
  });
});
