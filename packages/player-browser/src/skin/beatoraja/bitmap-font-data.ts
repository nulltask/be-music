// The text format of AngelCode `.fnt` fonts. Pixi's own parser cuts code points above U+FFFF to 16 bits, which puts the
// letters of an emoji font over others.

import type { BitmapFontData } from 'pixi.js';
import { bitmapFontVerticalPadding } from './text-metrics.ts';

/** A parsed `.fnt` font; its glyphs stand under their characters. */
export interface BeatorajaBitmapFontData extends BitmapFontData {
  /** The size of a page (`scaleW`, `scaleH`). */
  readonly pageWidth: number;
  readonly pageHeight: number;
  /** The padding above and below each glyph, together, and the part of it below. */
  readonly verticalPadding: number;
  readonly bottomPadding: number;
  /**
   * How far under the top of a line the capitals start, padding included: the `yoffset` of the first of
   * {@link VERTICAL_ANCHORS} the font has. Letters borrowed from another font are moved by the difference.
   */
  readonly anchorOffset: number;
}

/** The letters beatoraja lines two `.fnt` fonts up by, the first a font has. */
const VERTICAL_ANCHORS = ['S', 'P', 'A', 'N', 'O', 'T', 'H', 'E', 'R', '[', ']', 'M', '0'];

type Attributes = Readonly<Record<string, string>>;

/** Parses the text of a `.fnt` file, or returns `undefined` for another format (binary and XML ones). */
export function parseBeatorajaBitmapFont(text: string): BeatorajaBitmapFontData | undefined {
  if (!text.startsWith('info ')) return undefined;
  const chars: BitmapFontData['chars'] = {};
  const pages: BitmapFontData['pages'] = [];
  const byId = new Map<number, string>();
  const kernings: Attributes[] = [];
  let info: Attributes = {};
  let common: Attributes = {};
  let firstVisible: number | undefined;
  for (const line of text.split(/\r\n|\n|\r/)) {
    const tag = /^[a-z]+(?=\s)/i.exec(line)?.[0];
    if (tag === 'char') {
      const char = readAttributes(line);
      const id = integer(char.id);
      if (id <= 0 || id > 0x10ffff) continue;
      const letter = String.fromCodePoint(id);
      const glyph = {
        id,
        page: integer(char.page),
        x: integer(char.x),
        y: integer(char.y),
        width: integer(char.width),
        height: integer(char.height),
        xOffset: integer(char.xoffset),
        yOffset: integer(char.yoffset),
        xAdvance: integer(char.xadvance),
        kerning: {},
      };
      byId.set(id, letter);
      chars[letter] = glyph as (typeof chars)[string];
      if (glyph.height > 0) firstVisible ??= glyph.yOffset;
    } else if (tag === 'kerning') kernings.push(readAttributes(line));
    else if (tag === 'info') info = readAttributes(line);
    else if (tag === 'common') common = readAttributes(line);
    else if (tag === 'page') {
      const page = readAttributes(line);
      pages.push({ id: integer(page.id), file: page.file ?? '' });
    }
  }
  for (const { first, second, amount } of kernings) {
    const before = byId.get(integer(first));
    const after = byId.get(integer(second));
    if (before !== undefined && after !== undefined) chars[after]!.kerning[before] = integer(amount);
  }
  // libGDX gives a font without a space one as wide as its `l`, or as its first letter.
  if (chars[' '] === undefined) {
    const like = chars.l ?? Object.values(chars).find(({ width, height }) => width > 0 && height > 0);
    if (like !== undefined) {
      const empty = { x: 0, y: 0, width: 0, height: 0, xOffset: 0, yOffset: 0, kerning: {} };
      chars[' '] = { ...empty, id: 32, page: like.page, xAdvance: like.xAdvance } as (typeof chars)[string];
    }
  }
  const lineHeight = integer(common.lineHeight);
  const anchor = VERTICAL_ANCHORS.find((letter) => (chars[letter]?.height ?? 0) > 0);
  const [, , bottom = 0] = (info.padding ?? '').split(',').map(integer);
  return {
    chars,
    pages,
    lineHeight,
    fontSize: integer(info.size),
    fontFamily: info.face ?? '',
    baseLineOffset: common.base === undefined ? 0 : lineHeight - integer(common.base),
    pageWidth: integer(common.scaleW),
    pageHeight: integer(common.scaleH),
    verticalPadding: bitmapFontVerticalPadding(text),
    bottomPadding: bottom,
    anchorOffset: anchor === undefined ? (firstVisible ?? 0) : chars[anchor]!.yOffset,
  };
}

function readAttributes(line: string): Attributes {
  const attributes: Record<string, string> = {};
  for (const [, name, quoted, plain] of line.matchAll(/([a-z]+)=(?:"([^"]*)"|(\S*))/gi)) {
    attributes[name!] = quoted ?? plain ?? '';
  }
  return attributes;
}

function integer(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : 0;
}
