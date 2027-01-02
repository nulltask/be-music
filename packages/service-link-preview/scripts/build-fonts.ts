// Packs the cards' typefaces (SIL OFL 1.1) out of the Fontsource packages into src/fonts.generated.bin and describes
// the pack in src/fonts.generated.ts: Inter Tight for Latin, Greek and Cyrillic, Noto Sans JP for Japanese, Chinese
// characters and symbols, and Noto Sans KR for Hangul, all in bold. `prepare` and the tests' global setup run it; by hand:
//   pnpm --filter @be-music/service-link-preview run build:fonts
//
// The pack starts with the glyph table, two little-endian 32-bit numbers per character: the code point, then the font's
// index (upper half) and the advance width in thousandths of an em (lower half). The fonts follow as TrueType files. Noto
// Sans JP stays in the slices Google Fonts cuts it into, so that drawing a card loads only the slices its text needs.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { decompress } from 'wawoff2';

const packageDir = resolve(import.meta.dirname, '..');
const require = createRequire(join(packageDir, 'package.json'));

/** The bold files of a Fontsource package whose subset name matches, in a stable order. */
function filesOf(name: string, subset: RegExp): string[] {
  const directory = join(dirname(require.resolve(`@fontsource/${name}/package.json`)), 'files');
  return readdirSync(directory)
    .filter((file) => subset.test(file))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((file) => join(directory, file));
}

/** In the order a character looks for its glyph. */
const sources = [
  // Latin first: the other subsets carry a few Latin letters too, and a word keeps its kerning within one font.
  { family: 'Inter Tight', files: filesOf('inter-tight', /^inter-tight-latin-700-normal\.woff2$/) },
  {
    family: 'Inter Tight',
    files: filesOf('inter-tight', /^inter-tight-(latin-ext|greek|cyrillic)-700-normal\.woff2$/),
  },
  { family: 'Noto Sans JP', files: filesOf('noto-sans-jp', /^noto-sans-jp-japanese-700-normal-\d+\.woff2$/) },
  { family: 'Noto Sans JP', files: filesOf('noto-sans-jp', /^noto-sans-jp-extra-700-normal\.woff2$/) },
  { family: 'Noto Sans KR', files: filesOf('noto-sans-kr', /^noto-sans-kr-korean-700-normal\.woff2$/) },
];

/** Every character of a TrueType font with its advance width in thousandths of an em. */
function advancesOf(font: Buffer): Map<number, number> {
  const tables = new Map<string, number>();
  for (let index = 0; index < font.readUInt16BE(4); index += 1) {
    const record = 12 + index * 16;
    tables.set(font.toString('latin1', record, record + 4), font.readUInt32BE(record + 8));
  }
  const table = (tag: string) => {
    const offset = tables.get(tag);
    if (offset === undefined) throw new Error(`The font has no ${tag} table.`);
    return offset;
  };
  const unitsPerEm = font.readUInt16BE(table('head') + 18);
  const metricCount = font.readUInt16BE(table('hhea') + 34);
  const hmtx = table('hmtx');
  const advances = new Map<number, number>();
  const add = (codePoint: number, glyph: number) => {
    if (glyph === 0) return;
    const units = font.readUInt16BE(hmtx + Math.min(glyph, metricCount - 1) * 4);
    advances.set(codePoint, Math.round((units * 1000) / unitsPerEm));
  };
  const cmap = table('cmap');
  for (let index = 0; index < font.readUInt16BE(cmap + 2); index += 1) {
    const subtable = cmap + font.readUInt32BE(cmap + 8 + index * 8);
    const format = font.readUInt16BE(subtable);
    if (format === 12) {
      for (let group = 0; group < font.readUInt32BE(subtable + 12); group += 1) {
        const at = subtable + 16 + group * 12;
        const first = font.readUInt32BE(at);
        for (let codePoint = first; codePoint <= font.readUInt32BE(at + 4); codePoint += 1)
          add(codePoint, font.readUInt32BE(at + 8) + codePoint - first);
      }
    } else if (format === 4) {
      const segments = font.readUInt16BE(subtable + 6) / 2;
      const [ends, starts] = [subtable + 14, subtable + 16 + segments * 2];
      const [deltas, ranges] = [starts + segments * 2, starts + segments * 4];
      for (let segment = 0; segment < segments; segment += 1) {
        const start = font.readUInt16BE(starts + segment * 2);
        const delta = font.readUInt16BE(deltas + segment * 2);
        const range = font.readUInt16BE(ranges + segment * 2);
        for (
          let codePoint = start;
          codePoint <= Math.min(font.readUInt16BE(ends + segment * 2), 0xfffe);
          codePoint += 1
        ) {
          const glyph =
            range === 0 ? codePoint : font.readUInt16BE(ranges + segment * 2 + range + (codePoint - start) * 2);
          add(codePoint, glyph === 0 ? 0 : (glyph + delta) & 0xffff);
        }
      }
    }
  }
  return advances;
}

const fonts: { family: string; bytes: Buffer }[] = [];
const glyphs = new Map<number, number>();
for (const { family, files } of sources) {
  if (files.length === 0) throw new Error(`Found no font files of ${family}.`);
  for (const file of files) {
    const bytes = Buffer.from(await decompress(readFileSync(file)));
    for (const [codePoint, advance] of advancesOf(bytes))
      if (!glyphs.has(codePoint)) glyphs.set(codePoint, fonts.length * 0x10000 + advance);
    fonts.push({ family, bytes });
  }
}

const table = Buffer.alloc(glyphs.size * 8);
[...glyphs].forEach(([codePoint, glyph], index) => {
  table.writeUInt32LE(codePoint, index * 8);
  table.writeUInt32LE(glyph, index * 8 + 4);
});
let offset = table.length;
const index = fonts.map(({ family, bytes }) => {
  const entry = { family, offset, length: bytes.length };
  offset += bytes.length;
  return entry;
});
writeFileSync(join(packageDir, 'src/fonts.generated.bin'), Buffer.concat([table, ...fonts.map(({ bytes }) => bytes)]));
writeFileSync(
  join(packageDir, 'src/fonts.generated.ts'),
  [
    '// Generated by scripts/build-fonts.ts. Do not edit.',
    `export const GLYPH_COUNT = ${glyphs.size};`,
    'export const FONTS: readonly { family: string; offset: number; length: number }[] = [',
    ...index.map((font) => `  { family: '${font.family}', offset: ${font.offset}, length: ${font.length} },`),
    '];',
    '',
  ].join('\n'),
);
console.log(`wrote src/fonts.generated.bin (${fonts.length} fonts, ${glyphs.size} characters, ${offset} bytes)`);
