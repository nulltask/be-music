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
  // A run is laid out every frame a number changes, so the characters are walked in place, without an array of them,
  // and a sign's cell is widened only once the digit after it shows it is a number's.
  let sign: TabularGlyph | undefined;
  for (const char of text) {
    let w: number;
    if (char >= '0' && char <= '9') {
      if (sign !== undefined) {
        x += digitAdvance - sign.w;
        sign.w = digitAdvance;
        sign = undefined;
      }
      w = digitAdvance;
    } else {
      w = measure(char);
      sign = isSign(char) ? signCandidate(glyphs, char, x, w) : undefined;
      if (sign !== undefined) {
        glyphs.push(sign);
        x += w;
        continue;
      }
    }
    glyphs.push({ char, x, w });
    x += w;
  }
  return { glyphs, width: x };
}

/**
 * The cell of a sign that is a number's if a digit follows: one at the start, or after neither a digit nor a letter.
 */
function signCandidate(glyphs: readonly TabularGlyph[], char: string, x: number, w: number): TabularGlyph | undefined {
  const before = glyphs.at(-1)?.char;
  return before === undefined || !/[\p{L}\p{N}]/u.test(before) ? { char, x, w } : undefined;
}

/** `+`, `-`, `−` or `±`: a number's sign when a digit follows and no digit or letter comes before it. */
function isSign(char: string): boolean {
  return char === '+' || char === '-' || char === '\u2212' || char === '\u00b1';
}
