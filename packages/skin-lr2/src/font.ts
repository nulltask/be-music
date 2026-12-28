/**
 * LR2 bitmap font support — `.lr2font` text-format parser, glyph map builder, and LR2 → Unicode character-code
 * conversion.
 *
 * `.lr2font` directives (per `docs/LR2SkinHelp.md` line 2099+):
 *
 * - `#S <n>` — base font size (px). Reference height for the glyph cells; DST height is divided by this to compute the
 *   render-time scale factor.
 * - `#M <n>` — character spacing (px), can be negative for tight text where successive glyphs overlap.
 * - `#T <gr> <relative-path>` — declares image #`gr` referencing a PNG / BMP. Path is RELATIVE TO THE `.lr2font` FILE
 *   (not the skin CSV like `#IMAGE`).
 * - `#R <charCode> <gr> <x> <y> <w> <h>` — glyph rect: take from image `gr` the rect `(x, y, w, h)` and treat it as the
 *   bitmap for LR2 character code `charCode`. Glyph height is the base size (`#S`); a height different from `#S` is
 *   rescaled at render time.
 *
 * LR2 character codes are NOT Unicode. They follow:
 *
 * - `0..255` — ASCII and the single-byte half-width katakana (`161..223`) direct
 * - `256..8126` — Shift-JIS multibyte minus `32832` offset
 * - `8127..15306` — Shift-JIS multibyte minus `49281` offset
 *
 * The two SJIS branches encode the upper / lower SJIS double-byte ranges (`0x81xx..0x9Fxx` and `0xE0xx..0xFCxx`), with
 * the offset picked so the result fits in a small dense int range. We round- trip through a runtime-built UTF-16 ↔ SJIS
 * table for full Japanese coverage without bundling a static SJIS table.
 */

const SJIS_OFFSET_RANGE_1 = 32832;
const SJIS_OFFSET_RANGE_2 = 49281;
const SJIS_RANGE_1_END = 8126;
const SJIS_RANGE_2_START = 8127;
const SJIS_RANGE_2_END = 15306;
const HALF_WIDTH_KATAKANA_START = 0xff61;
const HALF_WIDTH_KATAKANA_END = 0xff9f;

/** Glyph rect inside a font's source image. */
export interface LR2FontGlyph {
  /** Image index (`#T <gr>` declaration order). */
  gr: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A parsed `.lr2font` file. */
export interface LR2BitmapFont {
  /** Base reference size (`#S`). DST height ÷ this = render scale. */
  baseSize: number;
  /** Per-character spacing in source-pixel units (`#M`). Can be negative. */
  spacing: number;
  /** Image index → relative path from the `.lr2font` file. */
  images: Map<number, string>;
  /** LR2 character code → glyph rect. */
  glyphs: Map<number, LR2FontGlyph>;
}

/**
 * Parses a `.lr2font` source text into the structured form. Lines are tokenized on whitespace; unknown directives are
 * silently skipped so future `#X` keywords don't break the parse. Unparseable numeric fields fall back to `0`.
 */
export function parseLR2Font(source: string): LR2BitmapFont {
  const font: LR2BitmapFont = {
    baseSize: 22,
    spacing: 0,
    images: new Map(),
    glyphs: new Map(),
  };
  let end = -1;
  while (end < source.length) {
    const start = end + 1;
    end = source.indexOf('\n', start);
    if (end < 0) end = source.length;
    if (readPlainGlyph(source, start, end, font.glyphs)) continue;
    const line = stripLineComment(source.slice(start, end)).trim();
    if (line.length === 0) continue;
    const tokens = line.split(/[\s,]+/).filter((token) => token.length > 0);
    const head = tokens[0];
    if (!head || !head.startsWith('#')) continue;
    const command = head.toUpperCase();
    if (command === '#S') {
      font.baseSize = toIntOrZero(tokens[1]) || font.baseSize;
    } else if (command === '#M') {
      font.spacing = toIntOrZero(tokens[1]);
    } else if (command === '#T') {
      const gr = toIntOrZero(tokens[1]);
      const path = tokens.slice(2).join(' ');
      if (path.length > 0) font.images.set(gr, path);
    } else if (command === '#R') {
      const code = toIntOrZero(tokens[1]);
      const gr = toIntOrZero(tokens[2]);
      const x = toIntOrZero(tokens[3]);
      const y = toIntOrZero(tokens[4]);
      const w = toIntOrZero(tokens[5]);
      const h = toIntOrZero(tokens[6]);
      if (w > 0 && h > 0) {
        font.glyphs.set(code, { gr, x, y, w, h });
      }
    }
  }
  return font;
}

const PLAIN_GLYPH = '#R';
/** The numbers of the `#R` line {@link readPlainGlyph} reads: code, image, x, y, width and height. */
const plainNumbers = new Int32Array(6);

/**
 * Reads the line of `source` from `start` to `end` if it is a `#R` with nothing but whole numbers, and answers whether
 * it was. A Japanese font has thousands of these lines and little else, and a split of each into strings leaves tens of
 * megabytes of garbage as a song starts.
 */
function readPlainGlyph(source: string, start: number, end: number, glyphs: LR2BitmapFont['glyphs']): boolean {
  if (!source.startsWith(PLAIN_GLYPH, start)) return false;
  const numbers = plainNumbers.fill(0);
  let at = start + PLAIN_GLYPH.length;
  let count = 0;
  while (at < end) {
    const separators = at;
    while (at < end && isPlainSeparator(source.charCodeAt(at))) at += 1;
    if (at === end) break;
    if (at === separators) return false;
    const isNegative = source.charCodeAt(at) === MINUS;
    if (isNegative) at += 1;
    const digits = at;
    let value = 0;
    for (; at < end; at += 1) {
      const digit = source.charCodeAt(at) - ZERO;
      if (digit < 0 || digit > 9) break;
      value = value * 10 + digit;
    }
    if (at === digits || at - digits > PLAIN_DIGITS) return false;
    if (count < numbers.length) numbers[count] = isNegative ? -value : value;
    count += 1;
  }
  const [code, gr, x, y, w, h] = numbers as unknown as [number, number, number, number, number, number];
  if (w > 0 && h > 0) glyphs.set(code, { gr, x, y, w, h });
  return true;
}

const MINUS = 0x2d;
const ZERO = 0x30;
/** As many digits as always fit in 32 bits. */
const PLAIN_DIGITS = 9;

function isPlainSeparator(code: number): boolean {
  // Space, comma, tab and the carriage return of a Windows line.
  return code === 0x20 || code === 0x2c || code === 0x09 || code === 0x0d;
}

function stripLineComment(line: string): string {
  // LR2 conventionally uses `//` (C++) line comments inside skin files. `.lr2font` follows the same convention for
  // compatibility with FontUtil-generated output.
  const slash = line.indexOf('//');
  return slash >= 0 ? line.slice(0, slash) : line;
}

function toIntOrZero(value: string | undefined): number {
  if (typeof value !== 'string') return 0;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Converts a single Unicode code point (UTF-16 BMP) to an LR2 char code, or `undefined` when the character has no SJIS
 * encoding (so the renderer can substitute a placeholder rect).
 *
 * Lazy-built SJIS encoding table — first call costs ~5-10 ms while we walk every double-byte SJIS sequence and decode
 * it via the platform's `TextDecoder('shift-jis')`. Subsequent calls are O(1) map lookups.
 */
export function unicodeToLR2CharCode(char: string): number | undefined {
  if (char.length === 0) return undefined;
  const codePoint = char.codePointAt(0)!;
  // ASCII branch — LR2 maps `0..255` straight to the single byte.
  if (codePoint < 0x80) {
    return codePoint;
  }
  // Half-width katakana (U+FF61..U+FF9F) are the single SJIS bytes 0xA1..0xDF, which LR2 maps straight as well.
  if (codePoint >= HALF_WIDTH_KATAKANA_START && codePoint <= HALF_WIDTH_KATAKANA_END) {
    return codePoint - HALF_WIDTH_KATAKANA_START + 0xa1;
  }
  const sjis = unicodeToSJIS(codePoint);
  if (sjis === undefined) return undefined;
  // SJIS double-byte: split into high/low and decimal-encode as `(high << 8) | low` (i.e. `high * 256 + low` per LR2
  // spec; the original Japanese phrasing translates to "convert the Shift-JIS character code to decimal").
  const decimal = sjis;
  if (decimal >= 33088 && decimal < 33088 + (SJIS_RANGE_1_END - 256 + 1) * 1) {
    // Range 1: `0x8140..0x9FFC` → 256..8126
    const lr2 = decimal - SJIS_OFFSET_RANGE_1;
    if (lr2 >= 256 && lr2 <= SJIS_RANGE_1_END) return lr2;
  }
  if (decimal >= 57408) {
    // Range 2: `0xE040..0xFCFC` → 8127..15306
    const lr2 = decimal - SJIS_OFFSET_RANGE_2;
    if (lr2 >= SJIS_RANGE_2_START && lr2 <= SJIS_RANGE_2_END) return lr2;
  }
  return undefined;
}

let unicodeToSJISTable: Map<number, number> | undefined;

function unicodeToSJIS(codePoint: number): number | undefined {
  if (!unicodeToSJISTable) {
    unicodeToSJISTable = buildUnicodeToSJISTable();
  }
  return unicodeToSJISTable.get(codePoint);
}

/**
 * Walks every valid SJIS double-byte sequence, decodes via the platform `TextDecoder('shift-jis')`, and indexes the
 * result by the resulting Unicode code point. Skips REPLACEMENT (U+FFFD) results so unmapped sequences don't poison the
 * table.
 *
 * Built lazily on first use. The cost is bounded — about 7000 valid SJIS pairs total, decoded in two byte loops.
 */
function buildUnicodeToSJISTable(): Map<number, number> {
  const map = new Map<number, number>();
  const decoder = new TextDecoder('shift-jis', { fatal: false });
  const buffer = new Uint8Array(2);
  const ranges: Array<readonly [number, number]> = [
    [0x81, 0x9f],
    [0xe0, 0xfc],
  ];
  for (const [highStart, highEnd] of ranges) {
    for (let high = highStart; high <= highEnd; high += 1) {
      // NEC's copy of the IBM extension characters (0xED, 0xEE). Windows encodes them as IBM's own codes (0xFA..0xFC),
      // so those are the ones LR2 looks up and its fonts carry.
      if (high === 0xed || high === 0xee) continue;
      for (let low = 0x40; low <= 0xfc; low += 1) {
        if (low === 0x7f) continue; // SJIS reserves 0x7F.
        buffer[0] = high;
        buffer[1] = low;
        const decoded = decoder.decode(buffer);
        if (decoded.length === 0) continue;
        const code = decoded.codePointAt(0);
        if (code === undefined || code === 0xfffd) continue;
        // Multi-character outputs (rare — combining marks etc.) are skipped; we can't represent them as a single LR2
        // char code anyway.
        if (decoded.length > 1) continue;
        const sjis = (high << 8) | low;
        // Multiple SJIS sequences can decode to the same Unicode (very rare). Keep the FIRST mapping so range-1
        // characters take precedence over range-2 duplicates, matching the LR2 char-code allocation order.
        if (!map.has(code)) {
          map.set(code, sjis);
        }
      }
    }
  }
  return map;
}

/**
 * Converts a string (UTF-16) into an array of LR2 character codes. Characters that don't map to LR2 (no SJIS encoding)
 * are returned as `undefined` slots so the renderer can stamp a placeholder.
 */
export function stringToLR2CharCodes(value: string): Array<number | undefined> {
  const codes: Array<number | undefined> = [];
  for (const char of value) {
    codes.push(unicodeToLR2CharCode(char));
  }
  return codes;
}
