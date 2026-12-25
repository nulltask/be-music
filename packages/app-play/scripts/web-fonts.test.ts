import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, test } from 'vite-plus/test';
import { BUILT_IN_BE_MUSIC_SKINS } from '@be-music/player-browser/skin';
import { dropWoffFallbacks, inlineAsset, isFontsourceStylesheet, isWebFontFile } from './web-fonts.ts';

const require = createRequire(import.meta.url);

describe('dropWoffFallbacks', () => {
  test('keeps the WOFF2 source and the rest of the rule', () => {
    const css = `@font-face {
  font-family: 'Orbitron';
  src: url(./files/a.woff2) format('woff2'), url(./files/a.woff) format('woff');
  unicode-range: U+0000-00FF;
}`;
    expect(dropWoffFallbacks(css)).toBe(`@font-face {
  font-family: 'Orbitron';
  src: url(./files/a.woff2) format('woff2');
  unicode-range: U+0000-00FF;
}`);
  });

  test('leaves a rule with only one source alone', () => {
    const css = `@font-face { src: url(a.woff) format('woff'); }`;
    expect(dropWoffFallbacks(css)).toBe(css);
  });
});

test('recognises the stylesheets of the @fontsource packages only', () => {
  expect(isFontsourceStylesheet('/x/node_modules/.pnpm/a/node_modules/@fontsource/orbitron/400.css')).toBe(true);
  expect(isFontsourceStylesheet('C:\\x\\node_modules\\@fontsource\\orbitron\\400.css?direct')).toBe(true);
  expect(isFontsourceStylesheet('/x/node_modules/basecoat-css/dist/basecoat.css')).toBe(false);
  expect(isFontsourceStylesheet('/x/node_modules/@fontsource/orbitron/files/a.woff2')).toBe(false);
});

test('keeps every font a file and leaves other assets to the default limit', () => {
  expect(isWebFontFile('assets/orbitron-latin-400-normal-abc.woff2')).toBe(true);
  expect(isWebFontFile('assets/main-abc.css')).toBe(false);
  expect(inlineAsset('/x/orbitron-latin-400-normal.woff2')).toBe(false);
  expect(inlineAsset('/x/icon.svg')).toBeUndefined();
});

test('bundles every face the built-in skins load', () => {
  const imports = [
    ...readFileSync(new URL('../src/web-fonts.ts', import.meta.url), 'utf8').matchAll(/^import '([^']+)';$/gmu),
  ].map((match) => match[1]!);
  const bundled = imports.flatMap((specifier) => {
    const css = readFileSync(require.resolve(specifier), 'utf8');
    const family = /font-family: '([^']+)'/u.exec(css)![1]!;
    const weight = /font-weight: (\d+)/u.exec(css)![1]!;
    // Nothing the build drops is a rule's only source.
    expect(dropWoffFallbacks(css)).not.toMatch(/\.woff\)/u);
    return `${weight} "${family}"`;
  });
  const loaded = BUILT_IN_BE_MUSIC_SKINS.flatMap((skin) => skin.fontLoads).map((font) =>
    font.replace(/^(\d+) \d+px (".+")$/u, '$1 $2'),
  );
  expect(bundled.sort()).toEqual([...new Set(loaded)].sort());
});
