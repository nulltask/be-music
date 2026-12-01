/** Tabular-figure layout for numerals drawn glyph by glyph. */

export interface TabularGlyph {
  char: string;
  /** Left edge of the glyph's cell, relative to the run's start. */
  x: number;
  /** Cell width — the shared digit advance for `0-9` and a number's sign, the glyph's own advance otherwise. */
  w: number;
}

/**
 * Lays out a string with tabular (fixed-width) figures. Canvas 2D — which Pixi `Text` rasterizes through — exposes no
 * `font-feature-settings`, so OpenType `tnum` can't be switched on; instead every digit gets a cell as wide as the
 * widest digit, and callers centre each glyph in its cell. A number's sign (`+`, `-`, `−` or `±` before a digit, at
 * the start or after a non-alphanumeric) gets the same cell, so `+12`, `-12` and `±0` line up with each other. Other
 * characters (`/`, `%`, `.`, `x`, spaces, a hyphen inside `2026-12-01`) keep their natural advance. Returns the cells
 * plus the run's total width.
 */
export function layoutTabularRun(
  text: string,
  measure: (char: string) => number,
): { glyphs: TabularGlyph[]; width: number } {
  let digitAdvance = 0;
  for (let digit = 0; digit <= 9; digit += 1) {
    digitAdvance = Math.max(digitAdvance, measure(String(digit)));
  }
  const glyphs: TabularGlyph[] = [];
  let x = 0;
  const chars = [...text];
  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index]!;
    const w = isDigit(char) || isNumberSign(chars, index) ? digitAdvance : measure(char);
    glyphs.push({ char, x, w });
    x += w;
  }
  return { glyphs, width: x };
}

function isDigit(char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9';
}

const SIGNS = new Set(['+', '-', '\u2212', '\u00b1']);

/** Whether `chars[index]` is a number's sign: a sign before a digit, not following a digit or a letter. */
function isNumberSign(chars: readonly string[], index: number): boolean {
  if (!SIGNS.has(chars[index]!) || !isDigit(chars[index + 1])) return false;
  const before = chars[index - 1];
  return before === undefined || !/[\p{L}\p{N}]/u.test(before);
}
