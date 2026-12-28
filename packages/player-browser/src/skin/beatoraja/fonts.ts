// Skin font loader for beatoraja `.luaskin` / `.json` themes.
//
// The skin's top-level `font[]` declares per-id font paths. Skins ship two flavors:
//   1. **TTF / OTF** — registered via the document's `FontFace` registry; consumed by Pixi `Text`
//      through CSS `font-family`.
//   2. **AngelCode `.fnt` (BMFont, text format)** — pre-rendered glyph atlas; parsed into a Pixi
//      `BitmapFont` and registered in Pixi's runtime cache; consumed by `BitmapText` through the
//      same `style.fontFamily` channel.
//
// Both branches surface the same per-id `(font-family, kind)` tuple so the skin view can pick the
// right `Text` / `BitmapText` constructor without needing to know how the font was loaded. Failures
// (path missing, decode error, parser hiccup) are logged and skipped — the cache lookup returns
// `undefined` and the consumer falls back to platform sans-serif via Pixi `Text`.
//
// Why BMFont matters: many community themes (e.g. GroundbreakinG) ship hand-tuned bitmap fonts for
// title / artist / score displays. Without BMFont support every label collapses to sans-serif and
// the design's intended metrics fall apart. Browsers can't load `.fnt` through `FontFace` (the
// magic bytes don't pass OpenType validation — OTS rejects them with `invalid sfntVersion`), so the
// loader has to detect the format and route to Pixi's BMFont stack instead.

import {
  asLoadedBytes,
  loadAssetBytes,
  resolveBeatorajaPath,
  type BeatorajaFontElement,
  type BeatorajaFontFallback,
  type BeatorajaFontType,
  type BeatorajaSkinFontId,
  type BeatorajaSkinFileEntry,
} from '@be-music/skin-beatoraja';
import { Cache, Texture } from 'pixi.js';
import { logger } from '../../logger.ts';
import { loadTextureFromBytes } from '../../media/textures.ts';
import { parseBeatorajaBitmapFont, type BeatorajaBitmapFontData } from './bitmap-font-data.ts';
import { BeatorajaBitmapFont, cssFontFamilies, type BeatorajaFallbackBitmapFont } from './bitmap-font.ts';

const log = logger('beatoraja-fonts');

/** What rendering pipe a loaded font is bound to. Drives the skin view's `Text` vs `BitmapText` pick. */
export type BeatorajaFontKind = 'css' | 'bitmap';

export interface BeatorajaLoadedFont {
  /** Author-declared font slot id from `font[].id`. */
  id: BeatorajaSkinFontId;
  /**
   * `font-family` name that addresses this font:
   * - `kind: 'css'` → the family registered with `document.fonts`. Used in `style.fontFamily`.
   * - `kind: 'bitmap'` → the key the Pixi runtime cache holds the `BitmapFont` under (the value
   *   stored in the cache is keyed `${family}-bitmap`, but `BitmapText.style.fontFamily` takes the
   *   bare family name and Pixi appends `-bitmap` internally).
   */
  family: string;
  /** Families of the vector fonts to take a letter from that a `kind: 'css'` font lacks, in their order. */
  fallbackFamilies: readonly string[];
  /** Resolved path inside the dropped file map. Used for diagnostics. */
  path: string;
  /** Which Pixi text class to render with. */
  kind: BeatorajaFontKind;
}

export interface BeatorajaFontCache {
  /**
   * The value for `style.fontFamily` of a font id: the list of families for a CSS font, the registered name for a bitmap
   * font. `undefined` when the slot wasn't loaded.
   */
  family(id: BeatorajaSkinFontId): string | undefined;
  /** Returns the rendering kind for a loaded slot, or `undefined` when the slot wasn't loaded. */
  kind(id: BeatorajaSkinFontId): BeatorajaFontKind | undefined;
  /** All successfully-loaded fonts, in declaration order. */
  values(): ReadonlyArray<BeatorajaLoadedFont>;
  /** Unregisters CSS/bitmap fonts owned by this cache. Safe to call more than once. */
  dispose(): void;
}

interface BeatorajaFontOwnedResources {
  cssFaces: FontFace[];
  bitmapFonts: { cacheKey: string; font: BeatorajaBitmapFont }[];
}

interface RegisteredBitmapFont {
  loaded: BeatorajaLoadedFont;
  cacheKey: string;
  font: BeatorajaBitmapFont;
}

/**
 * Load every `font[]` declaration into the appropriate registry — `document.fonts` for TTF/OTF or
 * Pixi's `Cache` for AngelCode `.fnt`. Each font gets a unique `font-family` name
 * (`beatoraja-skin-<entry and declarations>-<id>`) so neither concurrent skins nor the fonts an entry declares under
 * other options clobber each other's registrations.
 * A font's `fallback` is loaded with it: a `.fnt` font takes both kinds, a vector font only vector ones, as beatoraja does.
 *
 * Failures (path not found, unsupported format, decode error) are logged and skipped — the matching
 * lookup returns `undefined`, and the consumer falls back to the platform sans-serif via `Text`.
 */
export async function loadBeatorajaFonts(options: {
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>;
  entryPath: string;
  fonts: ReadonlyArray<Pick<BeatorajaFontElement, 'id' | 'path'> & Partial<BeatorajaFontElement>>;
}): Promise<BeatorajaFontCache> {
  const out = new Map<BeatorajaSkinFontId, BeatorajaLoadedFont>();
  const ownedResources: BeatorajaFontOwnedResources = { cssFaces: [], bitmapFonts: [] };
  const familyPrefix = `beatoraja-skin-${stableEntryHash(`${options.entryPath}\0${JSON.stringify(options.fonts)}`)}`;
  const { files, entryPath } = options;
  // Several fonts often share a fallback.
  const fallbackFamilies = new Map<string, Promise<string | undefined>>();
  const loadFallbackFamily = (path: string): Promise<string | undefined> => {
    let loading = fallbackFamilies.get(path);
    if (loading === undefined) {
      const family = `${familyPrefix}-f-${stableEntryHash(path)}`;
      loading = loadFontBytes(files, entryPath, path, 'fallback font').then(async (font) =>
        font !== undefined && (await registerCSSFont(family, font, ownedResources)) ? family : undefined,
      );
      fallbackFamilies.set(path, loading);
    }
    return loading;
  };
  const fallbackFonts = new Map<string, Promise<BeatorajaFallbackBitmapFont | undefined>>();
  const loadFallbackFont = ({
    path,
    type,
  }: BeatorajaFontFallback): Promise<BeatorajaFallbackBitmapFont | undefined> => {
    const key = `${type} ${path}`;
    let loading = fallbackFonts.get(key);
    if (loading === undefined) {
      loading = loadFontBytes(files, entryPath, path, 'fallback font').then((font) => {
        const data = font === undefined ? undefined : parseFont(font);
        return data === undefined
          ? undefined
          : { data, type, loadPage: (id) => loadBitmapFontPage(files, font!.path, data, id) };
      });
      fallbackFonts.set(key, loading);
    }
    return loading;
  };
  await Promise.all(
    options.fonts.map(async (decl) => {
      const font = await loadFontBytes(files, entryPath, decl.path, `font[${decl.id}]`);
      if (font === undefined) return;
      const family = `${familyPrefix}-${fontIdFamilySuffix(decl.id)}`;
      const fallback = decl.fallback ?? [];
      const vectorFamilies = await loadAll(
        fallback.filter(({ path }) => !isAngelCodeFntPath(path)).map(({ path }) => loadFallbackFamily(path)),
      );
      if (isAngelCodeFntPath(font.path)) {
        const bitmapFallbacks = fallback.filter(({ path }) => isAngelCodeFntPath(path)).map(loadFallbackFont);
        const registered = await registerBitmapFont({
          declId: decl.id,
          family,
          font,
          files,
          type: decl.type ?? 0,
          fallbacks: await loadAll(bitmapFallbacks),
          vectorFamilies,
        });
        if (registered !== undefined) {
          out.set(decl.id, registered.loaded);
          ownedResources.bitmapFonts.push({ cacheKey: registered.cacheKey, font: registered.font });
        }
        return;
      }
      if (await registerCSSFont(family, font, ownedResources)) {
        out.set(decl.id, { id: decl.id, family, fallbackFamilies: vectorFamilies, path: font.path, kind: 'css' });
      }
    }),
  );
  return makeCache(out, ownedResources);
}

async function loadAll<Value>(loading: readonly Promise<Value | undefined>[]): Promise<Value[]> {
  return (await Promise.all(loading)).filter((value) => value !== undefined);
}

interface FontFile {
  /** Resolved path inside the dropped file map. */
  readonly path: string;
  readonly bytes: Uint8Array;
}

async function loadFontBytes(
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>,
  basePath: string,
  path: string,
  what: string,
): Promise<FontFile | undefined> {
  const resolved = resolveBeatorajaPath(files, basePath, path);
  if (resolved === undefined) {
    log.warn(`${what} '${path}': not found in dropped file map`);
    return undefined;
  }
  const entry = files.get(resolved);
  // Fonts are typically eagerly loaded into the byte map (TTFS are tiny). If the entry was deferred,
  // pull it now — same `loadAssetBytes` helper the texture loader uses.
  const bytes = asLoadedBytes(entry) ?? (await loadAssetBytes(entry));
  if (bytes === undefined) {
    log.warn(`${what} '${resolved}': bytes not available`);
    return undefined;
  }
  return { path: resolved, bytes };
}

/** Adds a TTF or OTF font to the page under a family name. */
async function registerCSSFont(
  family: string,
  font: FontFile,
  ownedResources: BeatorajaFontOwnedResources,
): Promise<boolean> {
  // CSS-side prerequisites only matter for the FontFace branch. The BMFont branch needs Pixi's
  // runtime cache, which exists in any environment that loaded `pixi.js` — tests use jsdom which
  // doesn't ship `FontFace`, so guard the CSS branch and let BMFonts continue loading.
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !('fonts' in document)) return false;
  try {
    // Copy to a fresh, non-shared `ArrayBuffer`. The dropped-file map can hand back a
    // `Uint8Array<SharedArrayBuffer>` (some browsers' file readers return one), and
    // `FontFace`'s constructor signature only accepts a plain `ArrayBuffer`. Slicing the typed
    // array materializes a regular `ArrayBuffer` regardless of the source.
    const buffer = font.bytes.slice().buffer as ArrayBuffer;
    const face = new FontFace(family, buffer);
    await face.load();
    document.fonts.add(face);
    ownedResources.cssFaces.push(face);
    return true;
  } catch (error) {
    log.warn(`font '${font.path}': failed to register`, error);
    return false;
  }
}

function makeCache(
  map: Map<BeatorajaSkinFontId, BeatorajaLoadedFont>,
  ownedResources: BeatorajaFontOwnedResources,
): BeatorajaFontCache {
  let disposed = false;
  return {
    family: (id) => {
      const font = map.get(id);
      return font?.kind === 'css' ? cssFontFamilies([font.family, ...font.fallbackFamilies]) : font?.family;
    },
    kind: (id) => map.get(id)?.kind,
    values: () => Array.from(map.values()),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      unregisterCSSFaces(ownedResources.cssFaces);
      unregisterBitmapFonts(ownedResources.bitmapFonts);
      ownedResources.cssFaces.length = 0;
      ownedResources.bitmapFonts.length = 0;
      map.clear();
    },
  };
}

function unregisterCSSFaces(faces: ReadonlyArray<FontFace>): void {
  if (typeof document === 'undefined' || !('fonts' in document) || typeof document.fonts.delete !== 'function') {
    return;
  }
  for (const face of faces) {
    try {
      document.fonts.delete(face);
    } catch (error) {
      log.warn(`failed to unregister font face '${face.family}'`, error);
    }
  }
}

function unregisterBitmapFonts(fonts: ReadonlyArray<{ cacheKey: string; font: BeatorajaBitmapFont }>): void {
  for (const { cacheKey, font } of fonts) {
    try {
      Cache.remove(cacheKey);
    } catch (error) {
      log.warn(`failed to remove bitmap font cache '${cacheKey}'`, error);
    }
    try {
      font.destroy();
    } catch (error) {
      log.warn(`failed to destroy bitmap font '${cacheKey}'`, error);
    }
  }
}

function fontIdFamilySuffix(id: BeatorajaSkinFontId): string {
  return typeof id === 'number' ? String(id) : `s-${stableEntryHash(id)}`;
}

/** Identify AngelCode BMFont declarations by file extension — text-format `.fnt` is the only flavor we ship. */
function isAngelCodeFntPath(path: string): boolean {
  return path.toLowerCase().endsWith('.fnt');
}

/** The `.fnt` fonts read so far, by their bytes: every song loads those of its decide and play screens anew. */
const parsedFonts = new WeakMap<Uint8Array, BeatorajaBitmapFontData>();

/** Reads the text of a `.fnt` font, or logs why it cannot be. */
function parseFont({ path, bytes }: FontFile): BeatorajaBitmapFontData | undefined {
  const known = parsedFonts.get(bytes);
  if (known !== undefined) return known;
  // BMFont text format is ASCII / Latin-1 — TextDecoder defaults to UTF-8 which is a strict
  // superset for the printable subset BMFont uses, so this is safe even when the file was authored
  // on Windows with code-page 1252 line endings (the parser tolerates `\r\n`).
  const data = parseBeatorajaBitmapFont(new TextDecoder('utf-8').decode(bytes));
  if (data === undefined) log.warn(`font '${path}': not a recognized BMFont text format`);
  else parsedFonts.set(bytes, data);
  return data;
}

/** Decodes the page of an id, named relative to the `.fnt` file. */
async function loadBitmapFontPage(
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>,
  fntPath: string,
  data: BeatorajaBitmapFontData,
  id: number,
): Promise<Texture | undefined> {
  const page = data.pages.find((candidate) => candidate.id === id);
  if (page === undefined) return undefined;
  const file = await loadFontBytes(files, fntPath, page.file, `page of '${fntPath}'`);
  if (file === undefined) return undefined;
  try {
    // BMFont sheets can be TGA (WMII_FHD); browsers cannot decode those directly.
    const texture = await loadTextureFromBytes(file.path, file.bytes);
    if (texture === undefined) throw new Error('Unsupported bitmap font page');
    texture.label = file.path;
    texture.source.label = file.path;
    return texture;
  } catch (error) {
    log.warn(`font page '${file.path}': failed to decode`, error);
    return undefined;
  }
}

/**
 * Decode a `.fnt` file (text-format AngelCode BMFont), resolve its `page[].file` entries to page
 * textures from the dropped file map, build a `BitmapFont`, and register it in Pixi's runtime
 * cache under the `${family}-bitmap` key (matching what `BitmapText` looks up internally).
 *
 * Why we don't use Pixi's `loadBitmapFont`: that loader assumes the page images live behind a URL
 * the asset loader can fetch. Our pages live as `Uint8Array` in the dropped-file map, so we mirror
 * the same five steps (parse → resolve pages → decode → construct → cache) without going through
 * the asset URL machinery.
 */
async function registerBitmapFont(args: {
  declId: BeatorajaSkinFontId;
  family: string;
  font: FontFile;
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>;
  type: BeatorajaFontType;
  fallbacks: readonly BeatorajaFallbackBitmapFont[];
  vectorFamilies: readonly string[];
}): Promise<RegisteredBitmapFont | undefined> {
  const fntPath = args.font.path;
  const parsed = parseFont(args.font);
  if (parsed === undefined) return undefined;
  let font: BeatorajaBitmapFont | undefined;

  // A page that fails to load leaves its letters without a picture; the others still draw.
  const pages = await Promise.all(parsed.pages.map(({ id }) => loadBitmapFontPage(args.files, fntPath, parsed, id)));
  const decoded = pages.filter((texture) => texture !== undefined);
  if (decoded.length === 0) {
    log.warn(`font[${args.declId}] '${fntPath}': no page textures decoded — abandoning font`);
    return undefined;
  }
  const pageCount = Object.values(parsed.chars).reduce((count, { page }) => Math.max(count, page + 1), 0);
  const textures = Array.from({ length: Math.max(pageCount, ...parsed.pages.map(({ id }) => id + 1)) }, (_, id) => {
    return pages[parsed.pages.findIndex((page) => page.id === id)] ?? Texture.EMPTY;
  });

  try {
    // Override `fontFamily` on the parsed data so the cache key matches our skin-prefixed family
    // (the parser fills it from the `info face=` line, which collides across skins). The resulting
    // BitmapFont reads its identity from this field.
    //
    // Normalize `fontSize` to its absolute value to mirror upstream's *effective* behavior.
    //
    // AngelCode BMFont's `info size=N` line uses the sign as a UNIT HINT — POSITIVE = points,
    // NEGATIVE = pixels — and the generator embeds that sign in the `.fnt` output verbatim.
    // GroundbreakinG's `Title.fnt` ships `size=-120` ("120 pixel glyphs"), and skins targeting
    // it pair the convention by authoring `text.size = -118` to match.
    //
    // Upstream `SkinTextBitmap.SkinTextBitmapSource.createCacheableFont` parses the `size=N` value
    // verbatim into `originalSize` (the negative is preserved), and `SkinTextBitmap.draw` line 59
    // computes `scale = this.size / originalSize`. Because BOTH `this.size` (= `text.size`) and
    // `originalSize` carry the same sign, the negatives CANCEL at scale time and produce a
    // positive ratio (`-118 / -120 = +0.983`). Final rendered glyph height ends up
    // `|originalSize| * scale ≈ |text.size|` px.
    //
    // Pixi's `bitmapFontTextParser` likewise carries the literal `-120` straight into
    // `BitmapFont.baseMeasurementFontSize`, but `getBitmapTextLayout` computes
    // `scale = style.fontSize / baseMeasurementFontSize` — and Pixi's TextStyle treats
    // `fontSize` as an unsigned magnitude (a negative input has no well-defined meaning in the
    // CSS/canvas pipelines `Text` and `BitmapText` share). We can't pass through a negative
    // `style.fontSize` to reproduce upstream's double-negative cancellation, so we sign-strip
    // BOTH sides instead — `Math.abs(parsed.fontSize)` here, paired with `Math.abs(element.size)`
    // in `view/beatoraja/skin-view/text.ts`'s `buildTextEntry`. The result is mathematically
    // equivalent: `+118 / +120 = +0.983`, same scale, same rendered glyph height.
    //
    // User report: without this normalization, `style.fontSize = abs(text.size)` (the only
    // value Pixi will accept) divided by negative `parsed.fontSize` gave a NEGATIVE Pixi scale,
    // and `AbstractBitmapTextPipe` rendered the text 180° flipped (gdbg DECIDE's title and
    // artist appeared upside-down).
    const normalizedFontSize = Math.abs(parsed.fontSize);
    const sized = { ...parsed, fontFamily: args.family, fontSize: normalizedFontSize };
    font = new BeatorajaBitmapFont({
      data: sized,
      textures,
      type: args.type,
      fallbacks: args.fallbacks,
      vectorFamilies: args.vectorFamilies,
    });
    // Pixi's `BitmapText` looks up `Cache.get(`${family}-bitmap`)` — register under that exact key.
    const cacheKey = `${args.family}-bitmap`;
    Cache.set(cacheKey, font);
    // eslint-disable-next-line no-console
    console.log(
      '[beatoraja-fonts] bitmap font registered',
      JSON.stringify({
        id: args.declId,
        family: args.family,
        path: fntPath,
        pages: decoded.length,
        chars: Object.keys(parsed.chars).length,
        lineHeight: parsed.lineHeight,
        fontSize: normalizedFontSize,
        rawFontSize: parsed.fontSize,
      }),
    );
    return {
      loaded: { id: args.declId, family: args.family, fallbackFamilies: [], path: fntPath, kind: 'bitmap' },
      cacheKey,
      font,
    };
  } catch (error) {
    if (font !== undefined) {
      font.destroy();
    } else {
      destroyPageTextures(decoded);
    }
    log.warn(`font[${args.declId}] '${fntPath}': failed to construct BitmapFont`, error);
    return undefined;
  }
}

function destroyPageTextures(textures: ReadonlyArray<Texture>): void {
  for (const texture of textures) {
    if (!texture.destroyed) {
      texture.destroy(true);
    }
  }
}

/**
 * Stable, dependency-free 32-bit hash of a string. We only use it to derive a unique font-family
 * suffix per entry, so a real cryptographic hash is overkill — collision probability for the few dozen
 * entries a session loads is negligible. Pure JS so the build doesn't pull in `node:crypto`.
 */
function stableEntryHash(path: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < path.length; i += 1) {
    h ^= path.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
