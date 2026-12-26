// Strict-typed normalization for beatoraja `text[]` and `font[]` declarations.
//
// Beatoraja text elements differ from `image[]` / `value[]` in that they have no source rect — instead they pair a
// font id with a size and an op-code reference (`ref`). The renderer pulls the actual string from the runtime
// (song title, current judge label, etc.) using `ref`, lays it out in the font, and paints the result inside the
// destination's bounding box.
//
// At parser level we only normalize the declaration shape. Font loading and text-content resolution are renderer
// concerns that live in `@be-music/player-browser`.

import { flattenBeatorajaElements, type NormalizedElement } from './base.ts';
import { isBeatorajaLuaFunctionValue, type BeatorajaLuaFunctionValue } from '../lua.ts';
import { finiteNumber, numberField, stringField } from './convert.ts';
import type { BeatorajaImageId } from './image.ts';
import type { BeatorajaSkinFontId } from '../types.ts';

export type BeatorajaStringPropertyRef = number | BeatorajaLuaFunctionValue;

/** Optional alignment hint. Most authors leave it unset (`'left'` is the beatoraja default). */
export type BeatorajaTextAlign = 'left' | 'center' | 'right';

export interface BeatorajaTextElement {
  /**
   * Same id space as `image[]` / `value[]` — destinations reference text elements with `dst[].id` matching this.
   */
  id: BeatorajaImageId;
  /** Font slot id (`font[].id`). Numeric and symbolic string ids are both valid. */
  fontId: BeatorajaSkinFontId;
  /** Font size in skin-pixel units. */
  size: number;
  /**
   * Op-code reference for the dynamic string contents (song title, artist, current combo's word form, etc.).
   * `0` means "no ref" — a static label the author baked in.
   */
  ref: number;
  /** Optional `value` StringProperty. Beatoraja evaluates this instead of `ref` when authored. */
  valueProperty?: BeatorajaStringPropertyRef;
  /**
   * Optional pre-rendered string. Beatoraja's Lua skins use this to bake in a literal label
   * (e.g. `"Avg 5.23 ms"` computed at scene mount via `main_state.number(374)` and stored as a
   * static string for the renderer). When set, takes precedence over `ref` / `valueProperty`.
   */
  constantText?: string;
  /** Rendering alignment. Defaults to `'left'`. */
  align: BeatorajaTextAlign;
  /**
   * How a text wider than its destination is handled: `0` (the default) runs over it, `1` is drawn narrower to fit, and
   * `2` ends at the last letter that fits. {@link wrapping} goes first.
   */
  overflow: number;
  /**
   * Outline / drop-shadow styling (audit 2.10). Beatoraja's JSONSkin.Text serializes colors as
   * 8-char `RRGGBBAA` hex strings (e.g. `"165423ff"` = beginner green). When the outline / shadow
   * is "off" the alpha byte is `00` so the renderer can gate on `alpha > 0` instead of needing a
   * separate enabled flag.
   */
  outlineColor: BeatorajaTextRGBA;
  outlineWidth: number;
  shadowColor: BeatorajaTextRGBA;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowSmoothness: number;
  /**
   * Word-wrap toggle (`boolean wrapping = false` upstream). When true the renderer wraps the
   * rendered text inside the destination box rather than letting it overflow / shrink.
   */
  wrapping: boolean;
  /** `if` codes that gate visibility (from `if`/`values` flattening). */
  ifCodes: ReadonlyArray<number>;
}

/** Parsed `RRGGBBAA` hex color split into Pixi-friendly components. */
export interface BeatorajaTextRGBA {
  /** 24-bit RGB packed `0xRRGGBB`. */
  rgb: number;
  /** Alpha 0..1 (so it can be passed straight into Pixi `style.dropShadow.alpha`). */
  alpha: number;
}

/** `font[].type` of a `.fnt` font: its pages as they are, or distances to the glyphs' edges (1, 2 with colours). */
export type BeatorajaFontType = 0 | 1 | 2;

/** One entry of a font's `fallback`, for the characters the fonts before it do not have. */
export interface BeatorajaFontFallback {
  /** Path relative to the skin file. */
  path: string;
  type: BeatorajaFontType;
}

export interface BeatorajaFontElement {
  id: BeatorajaSkinFontId;
  /** Path relative to the skin file. */
  path: string;
  type: BeatorajaFontType;
  fallback: readonly BeatorajaFontFallback[];
}

export function normalizeBeatorajaTexts(input: unknown): BeatorajaTextElement[] {
  const flattened = flattenBeatorajaElements(input);
  const out: BeatorajaTextElement[] = [];
  for (const entry of flattened) {
    const normalized = normalizeOne(entry);
    if (normalized !== undefined) out.push(normalized);
  }
  return out;
}

function normalizeOne(entry: NormalizedElement): BeatorajaTextElement | undefined {
  const f = entry.fields;
  const id = f.id;
  if (typeof id !== 'string' && typeof id !== 'number') return undefined;
  const valueProperty = stringPropertyField(f.value);
  const constantText = stringField(f, 'constantText');
  return {
    id,
    fontId: fontIdField(f, 'font', 0),
    size: numberField(f, 'size', 24),
    ref: numberField(f, 'ref', 0),
    ...(valueProperty !== undefined ? { valueProperty } : {}),
    ...(constantText !== undefined ? { constantText } : {}),
    align: alignField(f.align),
    overflow: numberField(f, 'overflow', 0),
    // Outline / shadow styling (audit 2.10). The default `RRGGBBAA = "ffffff00"` is white with
    // 0% alpha — same sentinel beatoraja uses for "feature disabled". The renderer should gate
    // its stroke / dropShadow application on `alpha > 0`.
    outlineColor: parseBeatorajaTextRGBA(f.outlineColor, 0xffffff, 0),
    outlineWidth: numberField(f, 'outlineWidth', 0),
    shadowColor: parseBeatorajaTextRGBA(f.shadowColor, 0xffffff, 0),
    shadowOffsetX: numberField(f, 'shadowOffsetX', 0),
    shadowOffsetY: numberField(f, 'shadowOffsetY', 0),
    shadowSmoothness: numberField(f, 'shadowSmoothness', 0),
    wrapping: f.wrapping === true || f.wrapping === 1,
    ifCodes: entry.ifCodes,
  };
}

/**
 * Parse beatoraja's `RRGGBBAA` 8-char hex string into `{rgb, alpha}`. Tolerates 6-char
 * `RRGGBB` (alpha defaults to 1.0) and falls back to the supplied default when the value is
 * missing / malformed. Used by both the runtime parser (for `text[]` outline / shadow) and
 * future bpmgraph / gaugegraph color fields.
 */
function parseBeatorajaTextRGBA(value: unknown, fallbackRGB: number, fallbackAlpha: number): BeatorajaTextRGBA {
  if (typeof value !== 'string') return { rgb: fallbackRGB, alpha: fallbackAlpha };
  const trimmed = value.startsWith('#') ? value.slice(1) : value;
  if (trimmed.length === 8) {
    // RRGGBBAA. Parse as base-16; if any byte is invalid, the integer fall back to NaN and
    // we drop to the default. The alpha byte gets normalized to 0..1.
    const num = Number.parseInt(trimmed, 16);
    if (!Number.isFinite(num)) return { rgb: fallbackRGB, alpha: fallbackAlpha };
    const rgb = (num >>> 8) & 0xffffff;
    const alpha = (num & 0xff) / 255;
    return { rgb, alpha };
  }
  if (trimmed.length === 6) {
    const num = Number.parseInt(trimmed, 16);
    if (!Number.isFinite(num)) return { rgb: fallbackRGB, alpha: fallbackAlpha };
    return { rgb: num & 0xffffff, alpha: 1 };
  }
  return { rgb: fallbackRGB, alpha: fallbackAlpha };
}

function alignField(value: unknown): BeatorajaTextAlign {
  if (typeof value === 'string') {
    const lower = value.toLowerCase();
    if (lower === 'center' || lower === 'right' || lower === 'left') return lower;
  }
  if (typeof value === 'number') {
    // Beatoraja accepts numeric align codes in some skins: 0 = left, 1 = center, 2 = right.
    if (value === 1) return 'center';
    if (value === 2) return 'right';
  }
  return 'left';
}

function stringPropertyField(value: unknown): BeatorajaStringPropertyRef | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (isBeatorajaLuaFunctionValue(value)) return value;
  return undefined;
}

function fontIdField(
  record: Readonly<Record<string, unknown>>,
  key: string,
  fallback: BeatorajaSkinFontId,
): BeatorajaSkinFontId {
  const v = record[key];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.length > 0) return v;
  return fallback;
}

/**
 * Normalize the top-level `font[]` array. Returns `[]` when the skin doesn't declare any fonts. Paths are
 * preserved verbatim — the renderer is responsible for resolving them through the dropped file map.
 */
export function normalizeBeatorajaFonts(input: unknown): BeatorajaFontElement[] {
  if (!Array.isArray(input)) return [];
  const out: BeatorajaFontElement[] = [];
  for (const entry of input) {
    if (entry === null || typeof entry !== 'object') continue;
    const obj = entry as Readonly<Record<string, unknown>>;
    const id = obj.id;
    const path = obj.path;
    if (typeof id !== 'number' && typeof id !== 'string') continue;
    if (typeof id === 'number' && !Number.isFinite(id)) continue;
    if (typeof id === 'string' && id.length === 0) continue;
    if (typeof path !== 'string' || path.length === 0) continue;
    out.push({ id, path, type: fontTypeField(obj.type), fallback: normalizeFontFallbacks(obj.fallback) });
  }
  return out;
}

/** `fallback`: paths, or objects with a `path` (`value` too, or the first text among its fields) and a `type`. */
function normalizeFontFallbacks(input: unknown): BeatorajaFontFallback[] {
  const entries: readonly unknown[] = Array.isArray(input) ? input : input === undefined ? [] : [input];
  return entries.flatMap((entry) => {
    if (typeof entry === 'string') return entry === '' ? [] : [{ path: entry, type: 0 as const }];
    if (entry === null || typeof entry !== 'object') return [];
    const record = entry as Readonly<Record<string, unknown>>;
    const path = [record.path, record.value, ...Object.values(record)].find(
      (value): value is string => typeof value === 'string' && value !== '',
    );
    return path === undefined ? [] : [{ path, type: fontTypeField(record.type) }];
  });
}

function fontTypeField(value: unknown): BeatorajaFontType {
  const type = finiteNumber(value);
  return type === 1 || type === 2 ? type : 0;
}
