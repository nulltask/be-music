/** The typefaces of the cards, as scripts/build-fonts.ts packs them, and what laying text out needs to know of them. */
export interface FontPack {
  /** The width of `text` in pixels at `size`. Kerning is left out, so the drawn text may be a little narrower. */
  measure: (text: string, size: number) => number;
  /** `text` in composed form and on one line, without the characters no typeface here has. */
  drawable: (text: string) => string;
  /** `text` cut into runs of one font family each. */
  runs: (text: string) => { family: string; text: string }[];
  /** The font files `text` needs. */
  filesFor: (text: string) => Uint8Array[];
}

interface Glyph {
  font: number;
  /** In thousandths of an em. */
  advance: number;
}

/** Reads a pack: `index` and `glyphCount` come from fonts.generated.ts, `bytes` from fonts.generated.bin. */
export function createFontPack(
  bytes: ArrayBuffer,
  index: readonly { family: string; offset: number; length: number }[],
  glyphCount: number,
): FontPack {
  const table = new DataView(bytes, 0, glyphCount * 8);
  const glyphs = new Map<number, Glyph>();
  for (let offset = 0; offset < table.byteLength; offset += 8) {
    const glyph = table.getUint32(offset + 4, true);
    glyphs.set(table.getUint32(offset, true), { font: glyph >>> 16, advance: glyph & 0xffff });
  }
  const glyphOf = (character: string) => glyphs.get(character.codePointAt(0)!);
  return {
    measure: (text, size) => {
      let width = 0;
      for (const character of text) width += glyphOf(character)?.advance ?? 0;
      return (width * size) / 1000;
    },
    drawable: (text) =>
      Array.from(text.normalize('NFC').replace(/\s+/g, ' '))
        .filter((character) => glyphs.has(character.codePointAt(0)!))
        .join('')
        .replace(/ +/g, ' ')
        .trim(),
    runs: (text) => {
      const runs: { family: string; text: string }[] = [];
      for (const character of text) {
        const glyph = glyphOf(character);
        if (glyph === undefined) continue;
        const { family } = index[glyph.font]!;
        const last = runs.at(-1);
        // A space belongs to the run it follows, so words of one script stay together.
        if (last !== undefined && (last.family === family || character === ' ')) last.text += character;
        else runs.push({ family, text: character });
      }
      return runs;
    },
    filesFor: (text) => {
      const fonts = new Set<number>();
      for (const character of text) {
        const glyph = glyphOf(character);
        if (glyph !== undefined) fonts.add(glyph.font);
      }
      return [...fonts]
        .sort((a, b) => a - b)
        .map((font) => new Uint8Array(bytes, index[font]!.offset, index[font]!.length));
    },
  };
}
