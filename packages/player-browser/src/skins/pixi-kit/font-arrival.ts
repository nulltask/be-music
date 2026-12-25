import { CanvasTextMetrics } from 'pixi.js';

/**
 * Web fonts that arrive after text was drawn. A canvas text measures and rasterizes with whatever faces are loaded at
 * that moment, and Pixi keeps both the measurements and the texture for as long as the text and its `TextStyle` stay the
 * same, so a face that loads later (a slow network, or a Japanese slice the browser fetches when a character first needs
 * it) would never show: labels stay in the fallback face, or are clipped to its widths.
 *
 * The kit therefore resolves its styles per generation ({@link textFontGeneration}): once faces arrive, the texts they
 * can change get a new style, which Pixi measures and rasterizes afresh. Texts of Latin characters alone keep theirs
 * through the arrival of a slice without any, so scrolling a Japanese list does not redraw every figure and label.
 */

/** The part of a `FontFace` that says which characters it draws. */
export type ArrivedFace = Pick<FontFace, 'unicodeRange'>;

/** How many times faces have arrived. */
let arrivals = 0;
/** {@link arrivals} at the last one with a face that draws Latin characters. */
let latinArrival = 0;
let listening = false;

const BEYOND_LATIN = /[\u{100}-\u{10ffff}]/u;
const LATIN_PROBE = 0x41;

/** Whether a CSS `unicode-range` covers the Latin letters. */
export function coversLatin(unicodeRange: string): boolean {
  return unicodeRange.split(',').some((part) => {
    const range = /^\s*U\+([0-9A-F?]+)(?:-([0-9A-F]+))?\s*$/iu.exec(part);
    if (range === null) return false;
    const from = Number.parseInt(range[1]!.replaceAll('?', '0'), 16);
    const to = Number.parseInt(range[2] ?? range[1]!.replaceAll('?', 'F'), 16);
    return from <= LATIN_PROBE && LATIN_PROBE <= to;
  });
}

/** Records that `faces` finished loading; `undefined` stands for faces the browser does not name. */
export function noteFontArrival(faces: readonly ArrivedFace[] | undefined): void {
  if (faces?.length === 0) return;
  arrivals += 1;
  if (faces !== undefined && !faces.some((face) => coversLatin(face.unicodeRange))) return;
  latinArrival = arrivals;
  // Pixi keeps each font's line metrics, measured on Latin capitals, by its CSS shorthand rather than by the style.
  CanvasTextMetrics.clearMetrics();
}

/** Changes whenever faces arrive: a screen that keeps its nodes between frames rebuilds them when it does. */
export function fontGeneration(): number {
  listen();
  return arrivals;
}

/** Changes when faces arrive that can draw `text` differently: part of the key of a style, or of a measurement of it. */
export function textFontGeneration(text: string): number {
  listen();
  return BEYOND_LATIN.test(text) ? arrivals : latinArrival;
}

function listen(): void {
  if (listening || typeof document === 'undefined') return;
  listening = true;
  document.fonts?.addEventListener?.('loadingdone', (event) => noteFontArrival(event.fontfaces));
}
